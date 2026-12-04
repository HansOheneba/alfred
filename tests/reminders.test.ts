import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { SupabaseSettings } from "@/lib/config";
import { checkinPayload } from "@/lib/notifications/push";
import { checkinAnswered, deliverCheckins, pendingCheckin, nothingToLog, skipRestOfToday, type CheckinSenders } from "@/lib/reminders/checkin-delivery";
import { checkinText, dueCheckin, slotClock, type CheckinOwner } from "@/lib/reminders/checkins";
import { reminderText } from "@/lib/reminders/due";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));

// Synthetic people only. Accra is on UTC all year, so local times read as UTC.
const owner = (change: Partial<CheckinOwner> = {}): CheckinOwner => ({
  ownerId: "owner",
  name: "Ama",
  timezone: "Africa/Accra",
  strength: "persistent",
  slots: [
    { slot: "morning", enabled: true, minute: 8 * 60 },
    { slot: "commute", enabled: true, minute: 13 * 60 },
    { slot: "evening", enabled: true, minute: 19 * 60 },
  ],
  chatId: 111,
  hasPush: true,
  ...change,
});
const at = (time: string) => new Date(`2026-11-29T${time}:00Z`);

describe("which check-in round is due", () => {
  it("asks at the check-in time on push and Telegram", () => {
    expect(dueCheckin(owner(), at("08:05"))).toEqual({ ownerId: "owner", slot: "morning", round: 0, localDate: "2026-11-29", slotMinute: 480, channels: ["push", "telegram"] });
    expect(dueCheckin(owner(), at("07:59"))).toBeNull();
  });

  it("repeats every 15 minutes for two hours, with Telegram once more after an hour", () => {
    expect(dueCheckin(owner(), at("08:14"))).toMatchObject({ round: 0 });
    expect(dueCheckin(owner(), at("08:16"))).toMatchObject({ round: 1, channels: ["push"] });
    expect(dueCheckin(owner(), at("08:31"))).toMatchObject({ round: 2, channels: ["push"] });
    expect(dueCheckin(owner(), at("09:01"))).toMatchObject({ round: 4, channels: ["push", "telegram"] });
    expect(dueCheckin(owner({ strength: "wont_let_go" }), at("09:31"))).toMatchObject({ round: 6, channels: ["push"] });
    expect(dueCheckin(owner(), at("10:14"))).toMatchObject({ round: 8 });
    expect(dueCheckin(owner(), at("10:15"))).toBeNull();
  });

  it("asks once for gentle reminders", () => {
    expect(dueCheckin(owner({ strength: "gentle" }), at("08:05"))).toMatchObject({ round: 0 });
    expect(dueCheckin(owner({ strength: "gentle" }), at("08:16"))).toBeNull();
  });

  it("moves on when the next check-in starts, and skips turned-off ones", () => {
    expect(dueCheckin(owner(), at("13:02"))).toMatchObject({ slot: "commute", round: 0 });
    const noAfternoon = owner({ slots: owner().slots.map((slot) => (slot.slot === "commute" ? { ...slot, enabled: false } : slot)) });
    expect(dueCheckin(noAfternoon, at("13:02"))).toBeNull();
  });

  it("doesn't repeat late at night", () => {
    const late = owner({ slots: [{ slot: "evening", enabled: true, minute: 21 * 60 + 50 }] });
    expect(dueCheckin(late, at("21:55"))).toMatchObject({ round: 0 });
    expect(dueCheckin(late, at("22:21"))).toBeNull();
  });

  it("uses their own clock", () => {
    // 13:05 UTC is 8:05 in New York in November.
    expect(dueCheckin(owner({ timezone: "America/New_York" }), at("13:05"))).toMatchObject({ slot: "morning", round: 0, localDate: "2026-11-29" });
    expect(dueCheckin(owner({ timezone: "Not/AZone" }), at("08:05"))).toBeNull();
  });

  it("needs somewhere to send it", () => {
    expect(dueCheckin(owner({ hasPush: false, chatId: null }), at("08:05"))).toBeNull();
    expect(dueCheckin(owner({ hasPush: false }), at("08:16"))).toBeNull();
  });
});

describe("check-in words", () => {
  it("asks first, then nudges", () => {
    expect(checkinText("evening", 0, "Ama")).toBe(reminderText("evening", "Ama"));
    expect(checkinText("morning", 1, "Ama")).toBe("Ama, want to drop in anything you spent today?");
    expect(checkinText("morning", 2, "")).toBe("Any payments to add?");
    expect(checkinText("morning", 4, "")).toBe("Want to drop in anything you spent today?");
    expect(slotClock(19 * 60)).toBe("7:00 PM");
  });

  it("only puts short plain text in a push, tagged so each one replaces the last", () => {
    expect(checkinPayload("Evening check-in. How did today go?")).toMatchObject({ kind: "checkin", checkin: { text: "Evening check-in. How did today go?" }, notification: { tag: "alfred-checkin" } });
    expect(() => checkinPayload("x".repeat(181))).toThrow();
    expect(() => checkinPayload("bad\u0007text")).toThrow();
    expect(() => checkinPayload("  ")).toThrow();
  });
});

describe("delivering check-ins on an ephemeral synthetic PostgreSQL", () => {
  const settings = {} as SupabaseSettings;
  const OWNER = "00000000-0000-4000-8000-0000000000d4";
  let db: PGlite;
  let telegram: ReturnType<typeof vi.fn<NonNullable<CheckinSenders["telegram"]>>>;
  let push: ReturnType<typeof vi.fn<NonNullable<NonNullable<CheckinSenders["push"]>["send"]>>>;
  const senders = (): CheckinSenders => ({
    telegram,
    push: { config: { publicKey: "p", privateKey: "k", subject: "mailto:alfred@example.invalid" }, send: push },
  });

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    }
  }, 30_000);
  beforeEach(async () => {
    await db.exec("delete from public.transactions; delete from auth.users;");
    await db.query("insert into auth.users(id,email) values($1::uuid,'ama@example.invalid')", [OWNER]);
    await db.query("update public.profiles set preferred_name='Ama', timezone='Africa/Accra', currency='GHS' where id=$1::uuid", [OWNER]);
    await db.query("update public.reminder_preferences set morning_enabled=true, morning_minute=480, commute_enabled=false, evening_enabled=false, reminder_strength='wont_let_go' where owner_id=$1::uuid", [OWNER]);
    await db.query("update public.telegram_accounts set telegram_user_id=222, chat_id=333, locked_at=now() where owner_id=$1::uuid", [OWNER]);
    await db.query("insert into public.push_subscriptions(owner_id,endpoint_hash,subscription) values($1::uuid,$2,$3::jsonb)", [OWNER, "a".repeat(64), JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/synthetic", keys: { p256dh: "p", auth: "a" } })]);
    telegram = vi.fn<NonNullable<CheckinSenders["telegram"]>>(async () => undefined);
    push = vi.fn<NonNullable<NonNullable<CheckinSenders["push"]>["send"]>>(async () => new Response(null, { status: 201 }));
    mocks.query.mockReset();
    mocks.query.mockImplementation(async (_configuration, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
  });
  afterAll(async () => { await db?.close(); });

  const sends = async () => (await db.query<{ round: number; channel: string }>("select round, channel from public.checkin_sends where owner_id=$1::uuid order by round, channel", [OWNER])).rows;

  it("sends each round once, however often it runs", async () => {
    expect(await deliverCheckins({ settings, now: at("08:05"), senders: senders() })).toEqual({ sent: 2 });
    expect(await deliverCheckins({ settings, now: at("08:09"), senders: senders() })).toEqual({ sent: 0 });
    expect(telegram).toHaveBeenCalledExactlyOnceWith(333, "Morning, Ama! Anything to log from last night?");
    expect(push).toHaveBeenCalledOnce();
    expect(push.mock.calls[0][2]).toBe("Morning, Ama! Anything to log from last night?");

    await deliverCheckins({ settings, now: at("08:16"), senders: senders() });
    await deliverCheckins({ settings, now: at("09:02"), senders: senders() });
    expect(await sends()).toEqual([
      { round: 0, channel: "push" }, { round: 0, channel: "telegram" },
      { round: 1, channel: "push" },
      { round: 4, channel: "push" }, { round: 4, channel: "telegram" },
    ]);
  });

  it("has Won't let go notifications open the full-screen check-in, every round", async () => {
    await deliverCheckins({ settings, now: at("08:05"), senders: senders() });
    await deliverCheckins({ settings, now: at("08:16"), senders: senders() });
    expect(push).toHaveBeenCalledTimes(2);
    for (const call of push.mock.calls) expect(call[5]).toBe(true);
  });

  it("has Persistent notifications open Chat, as before", async () => {
    await db.query("update public.reminder_preferences set reminder_strength='persistent' where owner_id=$1::uuid", [OWNER]);
    await deliverCheckins({ settings, now: at("08:05"), senders: senders() });
    await deliverCheckins({ settings, now: at("08:16"), senders: senders() });
    expect(push).toHaveBeenCalledTimes(2);
    for (const call of push.mock.calls) expect(call[5]).toBe(false);
  });

  it("stops once they log something after the check-in", async () => {
    await deliverCheckins({ settings, now: at("08:05"), senders: senders() });
    expect(await pendingCheckin(settings, OWNER, at("08:10"))).toEqual({ slot: "morning", name: "Morning check-in", time: "8:00 AM", text: "Morning, Ama! Anything to log from last night?", strength: "wont_let_go",
      // The full-screen check-in shows these; nothing logged yet today, and no usual spends.
      stats: { loggedToday: null, daysCheckedIn: 0, usual: [] } });

    await db.query(`insert into public.transactions(transaction_id,created_at,transaction_date,user_id,owner_id,type,amount,currency,category,description,status,updated_at,source_update_id)
      values(gen_random_uuid(),'2026-11-29T08:20:00Z','2026-11-29',$1::text,$1::uuid,'expense',12,'GHS','Food','Waakye','active','2026-11-29T08:20:00Z','synthetic')`, [OWNER]);
    expect(await deliverCheckins({ settings, now: at("08:31"), senders: senders() })).toEqual({ sent: 0 });
    expect(await pendingCheckin(settings, OWNER, at("08:31"))).toBeNull();
  });

  it("doesn't count something logged before the check-in", async () => {
    await db.query(`insert into public.transactions(transaction_id,created_at,transaction_date,user_id,owner_id,type,amount,currency,category,description,status,updated_at,source_update_id)
      values(gen_random_uuid(),'2026-11-29T07:30:00Z','2026-11-29',$1::text,$1::uuid,'expense',12,'GHS','Food','Bread','active','2026-11-29T07:30:00Z','synthetic')`, [OWNER]);
    expect(await checkinAnswered(settings, { ownerId: OWNER, localDate: "2026-11-29", slot: "morning", slotMinute: 480, timezone: "Africa/Accra" })).toBe(false);
    // Each check-in stands alone: spending logged in the morning doesn't answer the evening.
    expect(await checkinAnswered(settings, { ownerId: OWNER, localDate: "2026-11-29", slot: "evening", slotMinute: 1140, timezone: "Africa/Accra" })).toBe(false);
  });

  it("counts writing to Alfred after the check-in as an answer", async () => {
    const answered = () => checkinAnswered(settings, { ownerId: OWNER, localDate: "2026-11-29", slot: "morning", slotMinute: 480, timezone: "Africa/Accra" });
    const conversation = (await db.query<{ id: string }>("insert into public.conversations(owner_id) values($1::uuid) on conflict (owner_id) do update set updated_at=now() returning id::text", [OWNER])).rows[0].id;
    await db.query("insert into public.messages(conversation_id,owner_id,channel,role,body,created_at) values($1::uuid,$2::uuid,'web','assistant','Morning!','2026-11-29T08:10:00Z')", [conversation, OWNER]);
    expect(await answered()).toBe(false);
    await db.query("insert into public.messages(conversation_id,owner_id,channel,role,body,created_at) values($1::uuid,$2::uuid,'web','user','nothing yet','2026-11-29T08:12:00Z')", [conversation, OWNER]);
    expect(await answered()).toBe(true);
  });

  it("answers only the latest check-in after \"Nothing to log\"", async () => {
    await db.query("update public.reminder_preferences set commute_enabled=true, commute_minute=780 where owner_id=$1::uuid", [OWNER]);
    await deliverCheckins({ settings, now: at("08:05"), senders: senders() });
    await nothingToLog(settings, OWNER, at("08:10"));
    expect(await deliverCheckins({ settings, now: at("08:31"), senders: senders() })).toEqual({ sent: 0 });
    expect(await pendingCheckin(settings, OWNER, at("08:31"))).toBeNull();
    // The 1 PM check-in still comes.
    expect(await deliverCheckins({ settings, now: at("13:02"), senders: senders() })).toEqual({ sent: 2 });
    expect(await pendingCheckin(settings, OWNER, at("13:05"))).toMatchObject({ slot: "commute" });
  });

  it("says which check-ins are still to come, and \"No, skip today\" stops only today's", async () => {
    await db.query("update public.reminder_preferences set commute_enabled=true, commute_minute=780, evening_enabled=true, evening_minute=1140 where owner_id=$1::uuid", [OWNER]);
    await deliverCheckins({ settings, now: at("08:05"), senders: senders() });
    expect(await nothingToLog(settings, OWNER, at("08:10"))).toEqual({ date: at("08:10").toISOString().slice(0, 10), slot: "morning", later: ["commute", "evening"] });
    expect((await skipRestOfToday(settings, OWNER, at("08:11"))).later).toEqual(["commute", "evening"]);
    expect(await deliverCheckins({ settings, now: at("13:02"), senders: senders() })).toEqual({ sent: 0 });
    expect(await deliverCheckins({ settings, now: at("19:01"), senders: senders() })).toEqual({ sent: 0 });
    expect(await pendingCheckin(settings, OWNER, at("19:05"))).toBeNull();
    // Tomorrow morning's comes as usual.
    const tomorrow = new Date(at("08:02").getTime() + 24 * 60 * 60 * 1000);
    expect(await deliverCheckins({ settings, now: tomorrow, senders: senders() })).toEqual({ sent: 2 });
  });

  it("tries again within the round when a send fails, and drops devices that unsubscribed", async () => {
    telegram.mockRejectedValueOnce(new Error("synthetic outage"));
    push.mockResolvedValueOnce(new Response(null, { status: 410 }));
    expect(await deliverCheckins({ settings, now: at("08:05"), senders: senders() })).toEqual({ sent: 0 });
    expect(await sends()).toEqual([]);
    expect((await db.query("select 1 from public.push_subscriptions where owner_id=$1::uuid", [OWNER])).rows).toHaveLength(0);

    // Without the device, only Telegram is left, and it works this time.
    expect(await deliverCheckins({ settings, now: at("08:08"), senders: senders() })).toEqual({ sent: 1 });
    expect(await sends()).toEqual([{ round: 0, channel: "telegram" }]);
  });

  it("sends nothing on channels the deployment doesn't have", async () => {
    expect(await deliverCheckins({ settings, now: at("08:05"), senders: { telegram: null, push: null } })).toEqual({ sent: 0 });
    expect(await pendingCheckin(settings, OWNER, at("08:10"))).toBeNull();
  });
});
