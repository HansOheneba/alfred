import { readFile, readdir } from "node:fs/promises";
import vm from "node:vm";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { saysOnOpen } from "@/app/chat/chat-panel";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import type { SupabaseSettings } from "@/lib/config";
import { converse } from "@/lib/conversation/turn";
import type { ActionContext } from "@/lib/finance/action-router";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { FinanceAction } from "@/lib/finance/schemas";
import { checkinPayload } from "@/lib/notifications/push";
import { deliverCheckins, pendingCheckin, type CheckinSenders } from "@/lib/reminders/checkin-delivery";
import {
  codeMoney, fewerCheckins, freshStart, ladderFor, ladderPush, ladderSlot, letterPushes, likelySpends, logAgainHref, quietDays, weeklyLetter,
  type CheckinPlan, type PastSpend,
} from "@/lib/reminders/comeback";
import { daysCheckedIn, resumeCheckins } from "@/lib/reminders/comeback-store";
import { deliverWeeklyLetters } from "@/lib/reminders/weekly-letter";
import { profile } from "./helpers";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));

describe("counting quiet days and picking the ladder step", () => {
  it("counts whole local days since they were last active", () => {
    expect(quietDays("2026-12-03", "2026-12-03")).toBe(0);
    expect(quietDays("2026-12-03", "2026-11-30")).toBe(3);
    expect(quietDays("2027-01-02", "2026-12-30")).toBe(3);
  });

  it("leaves days 1–2 as they are, then steps through 3, 4, 6 and 14, plain in between, quiet after", () => {
    const steps = Array.from({ length: 17 }, (_, day) => {
      const ladder = ladderFor(day);
      return ladder.kind === "step" ? ladder.step : ladder.kind;
    });
    expect(steps).toEqual([
      "normal", "normal", "normal", "usual", "tip", "plain", "control",
      "plain", "plain", "plain", "plain", "plain", "plain", "plain", "last", "quiet", "quiet",
    ]);
    // Day 3 gave the tip already when there was no spend to bring up, so day 4 doesn't repeat it.
    expect(ladderFor(4, false)).toEqual({ kind: "step", step: "plain" });
  });

  it("rides on their latest check-in outside quiet hours", () => {
    const slot = (slot: "morning" | "commute" | "evening", minute: number, enabled = true) => ({ slot, minute, enabled });
    expect(ladderSlot([slot("morning", 480), slot("evening", 1200)])).toEqual({ slot: "evening", minute: 1200 });
    expect(ladderSlot([slot("morning", 480), slot("evening", 1350)])).toEqual({ slot: "morning", minute: 480 });
    expect(ladderSlot([slot("morning", 390), slot("evening", 1350)])).toBeNull();
    expect(ladderSlot([slot("morning", 480), slot("evening", 1200, false)])).toEqual({ slot: "morning", minute: 480 });
  });
});

describe("what each step says", () => {
  const base = { today: "2026-12-03", slot: "evening" as const, name: "Ama", ownCurrency: "GHS" };

  it("day 3 brings up their own spend from the same weekday", () => {
    expect(ladderPush("usual", { ...base, usual: { description: "Chop Bar", minor: 9600, currency: "GHS" } })).toEqual({
      title: "Same as last Thursday?",
      body: "Last Thursday you spent GHS 96 at Chop Bar.",
      actions: [{ action: "again", title: "Log GHS 96 again" }, { action: "nothing", title: "Nothing today" }],
      say: "Chop Bar 96",
    });
  });

  it("day 3 without such a spend gives the tip", () => {
    expect(ladderPush("usual", { ...base, usual: null })).toEqual(ladderPush("tip", { ...base, usual: null }));
  });

  it("day 4 is the tip", () => {
    expect(ladderPush("tip", { ...base, usual: null })).toEqual({
      title: "A quicker way to log",
      body: "Say “bolt 30 yesterday” and I’ll put it on the right day.",
      actions: [{ action: "nothing", title: "Nothing today" }, { action: "later", title: "Later" }],
    });
  });

  it("day 6 asks about too many check-ins", () => {
    expect(ladderPush("control", { ...base, usual: null })).toEqual({
      title: "Am I checking in too often?",
      body: "I can come by less, or at a better time for you.",
      actions: [{ action: "fewer", title: "Fewer check-ins" }, { action: "time", title: "Different time" }],
    });
  });

  it("day 14 is the last note", () => {
    expect(ladderPush("last", { ...base, usual: null })).toEqual({
      title: "I’ll go quiet for now",
      body: "Whenever you’re ready, just tell me what you spent. Your budgets will be right here.",
      actions: [{ action: "keep", title: "Keep checking in" }, { action: "quiet", title: "Go quiet" }],
    });
  });

  it("the days between are one plain check-in", () => {
    expect(ladderPush("plain", { ...base, usual: null })).toMatchObject({ title: "Evening check-in", body: "Ama, evening check-in. How did today go?" });
  });

  it("puts the buttons and the words to log in the push, checked like the text", () => {
    const push = ladderPush("usual", { ...base, usual: { description: "Chop Bar", minor: 9600, currency: "GHS" } });
    expect(checkinPayload(push.body, push.title, false, { actions: push.actions, say: push.say, gentle: true })).toMatchObject({
      checkin: { title: "Same as last Thursday?", actions: push.actions, say: "Chop Bar 96", gentle: true },
      notification: { tag: "alfred-checkin" },
    });
    expect(() => checkinPayload("Hi", "Hi", false, { actions: [{ action: "pay", title: "Pay" }] })).toThrow();
    expect(() => checkinPayload("Hi", "Hi", false, { actions: [], say: "x".repeat(81) })).toThrow();
  });

  it("writes amounts with the currency code, in the person's own currency", () => {
    expect(codeMoney(124_000, "GHS")).toBe("GHS 1,240");
    expect(codeMoney(1250, "PLN")).toBe("PLN 12.50");
    expect(ladderPush("usual", { ...base, ownCurrency: "PLN", usual: { description: "Żabka", minor: 4500, currency: "PLN" } }))
      .toMatchObject({ body: "Last Thursday you spent PLN 45 at Żabka.", say: "Żabka 45" });
  });
});

describe("\"Usually around now\"", () => {
  const spend = (description: string, minor: number, minute: number, date: string, category = "Food"): PastSpend =>
    ({ description, minor, currency: "GHS", category, type: "expense", minute, date });

  it("picks their own repeat spends near the check-in's time, most often first, three at most", () => {
    const spends = [
      spend("Dinner", 6000, 1190, "2026-11-20"), spend("Dinner", 6000, 1210, "2026-11-25"), spend("Dinner", 6000, 1150, "2026-12-01"),
      spend("Bolt home", 3500, 1230, "2026-11-28"), spend("Bolt home", 3500, 1240, "2026-12-02"),
      spend("Water", 500, 1260, "2026-11-29"), spend("Water", 500, 1205, "2026-11-30"),
      spend("Suya", 2000, 1200, "2026-11-10"), spend("Suya", 2000, 1200, "2026-11-11"),
      // Too far from 8 PM, or only once.
      spend("Breakfast", 1500, 480, "2026-11-29"), spend("Breakfast", 1500, 485, "2026-11-30"),
      spend("Cinema", 8000, 1200, "2026-11-30"),
    ];
    expect(likelySpends(spends, 1200, "GHS")).toEqual([
      { label: "Dinner · GHS 60", say: "Dinner 60" },
      // Bolt home and Water both came twice; Bolt home more recently.
      { label: "Bolt home · GHS 35", say: "Bolt home 35" },
      { label: "Water · GHS 5", say: "Water 5" },
    ]);
  });

  it("never offers Savings or Investment, which aren't spending", () => {
    const spends = [
      spend("Susu", 5000, 1200, "2026-11-20", "Savings"), spend("Susu", 5000, 1200, "2026-11-27", "Savings"),
      spend("T-bill", 10000, 1200, "2026-11-20", "Investment"), spend("T-bill", 10000, 1200, "2026-11-27", "Investment"),
    ];
    expect(likelySpends(spends, 1200, "GHS")).toEqual([]);
  });

  it("shows nothing without history", () => {
    expect(likelySpends([], 1200, "GHS")).toEqual([]);
  });
});

describe("the ladder's notification on the device", () => {
  const origin = "https://app.alfred.example";
  async function worker() {
    const source = await readFile(new URL("../public/alfred-push-sw.js", import.meta.url), "utf8");
    const handlers = new Map<string, (event: unknown) => void>();
    const openWindow = vi.fn(async () => null);
    const fetch = vi.fn(async () => new Response(null, { status: 200 }));
    const self = { location: { origin }, clients: { matchAll: vi.fn(async () => []), openWindow }, registration: { showNotification: vi.fn(async () => undefined) }, navigator: {}, addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler) };
    vm.runInNewContext(source, { self, URL, Object, Array, setTimeout, clearTimeout, fetch, encodeURIComponent, JSON });
    const fire = async (name: string, event: object) => {
      let done: Promise<unknown> = Promise.resolve();
      handlers.get(name)!({ ...event, waitUntil: (promise: Promise<unknown>) => { done = promise; } });
      await done;
    };
    return { self, openWindow, fetch, fire };
  }

  it("shows the step's own buttons, gently", async () => {
    const { self, fire } = await worker();
    const push = ladderPush("usual", { today: "2026-12-03", slot: "evening", name: "Ama", ownCurrency: "GHS", usual: { description: "Chop Bar", minor: 9600, currency: "GHS" } });
    const payload = checkinPayload(push.body, push.title, false, { actions: push.actions, say: push.say, gentle: true });
    await fire("push", { data: { json: () => payload } });
    expect(self.registration.showNotification).toHaveBeenCalledWith("Same as last Thursday?", {
      body: "Last Thursday you spent GHS 96 at Chop Bar.", data: { kind: "checkin", say: "Chop Bar 96" }, tag: "alfred-checkin",
      actions: [{ action: "again", title: "Log GHS 96 again" }, { action: "nothing", title: "Nothing today" }],
    });
  });

  it("sends \"Log … again\" to Alfred in chat, opens Reminders for a different time, and answers the rest in place", async () => {
    const data = { kind: "checkin", say: "Chop Bar 96" };
    const again = await worker();
    await again.fire("notificationclick", { action: "again", notification: { data, close: vi.fn() } });
    expect(again.openWindow).toHaveBeenCalledWith(`${origin}/chat?tap=1&say=Chop%20Bar%2096`);
    const time = await worker();
    await time.fire("notificationclick", { action: "time", notification: { data: { kind: "checkin" }, close: vi.fn() } });
    expect(time.openWindow).toHaveBeenCalledWith(`${origin}/settings?open=notifications`);
    for (const [action, answer] of [["fewer", "fewer"], ["keep", "resume"]]) {
      const tapped = await worker();
      await tapped.fire("notificationclick", { action, notification: { data: { kind: "checkin" }, close: vi.fn() } });
      expect(tapped.fetch).toHaveBeenCalledWith("/api/checkins", expect.objectContaining({ method: "POST", body: JSON.stringify({ answer }) }));
      expect(tapped.openWindow).not.toHaveBeenCalled();
    }
    for (const action of ["later", "quiet"]) {
      const tapped = await worker();
      await tapped.fire("notificationclick", { action, notification: { data: { kind: "checkin" }, close: vi.fn() } });
      expect(tapped.fetch).not.toHaveBeenCalled();
      expect(tapped.openWindow).not.toHaveBeenCalled();
    }
  });
});

describe("a tapped usual spend goes to Alfred in chat and gets a card", () => {
  it("opens chat with it, sent once, even into a conversation in use", () => {
    expect(logAgainHref("Chop Bar 96")).toBe("/chat?tap=1&say=Chop%20Bar%2096");
    const ready = { currency: "GHS", historyLoaded: true, sendingAllowed: true, messageCount: 12 };
    expect(saysOnOpen({ text: "Chop Bar 96", ...ready, asks: true })).toBe(true);
    // Without the tap it stays onboarding's rule: only into an empty conversation.
    expect(saysOnOpen({ text: "Chop Bar 96", ...ready })).toBe(false);
    // Still only a short spend: a link can't make Alfred do anything else.
    expect(saysOnOpen({ text: "delete everything", ...ready, asks: true })).toBe(false);
  });

  it("asks with Confirm and Cancel instead of saving", async () => {
    const store = new MemoryFinanceStore();
    const interpret = vi.fn(async (): Promise<FinanceAction> => ({ type: "chat", message: "Hello.", topic: "other" }));
    let id = 0;
    // The chat route sends a tapped spend with confirmTransactions "always".
    const ctx: ActionContext = {
      profile: profile(42, { currency: "GHS" }), store, now: new Date("2026-12-03T20:05:00.000Z"), updateId: 1, chatId: 0, confirmTransactions: "always", pendingTtlMs: 900_000,
      createId: () => `8f02f5de-5555-4555-8555-${String(++id).padStart(12, "0")}`, createActionId: () => `usual-${++id}`,
    };
    const reply = await converse("Dinner 60", ctx, { store, messages: new MemoryMessageLog(), interpret, createId: ctx.createId }, { channel: "web" });
    expect(interpret).not.toHaveBeenCalled();
    expect(reply.kind).toBe("confirm");
    expect((await store.listTransactions("42")).filter((row) => row.status === "active")).toEqual([]);
  });
});

describe("\"Fewer check-ins\" and starting fresh", () => {
  const plan = (strength: CheckinPlan["strength"], on: ("morning" | "commute" | "evening")[]): CheckinPlan => ({
    strength,
    slots: [
      { slot: "morning", enabled: on.includes("morning"), minute: 480 },
      { slot: "commute", enabled: on.includes("commute"), minute: 780 },
      { slot: "evening", enabled: on.includes("evening"), minute: 1200 },
    ],
  });
  const enabled = (value: CheckinPlan) => value.slots.filter((slot) => slot.enabled).map((slot) => slot.slot);

  it("keeps only the latest check-in when there's more than one", () => {
    const fewer = fewerCheckins(plan("persistent", ["morning", "commute", "evening"]));
    expect(enabled(fewer.plan)).toEqual(["evening"]);
    expect(fewer.plan.strength).toBe("persistent");
    expect(fewer.text).toBe("Okay, I’ll only check in in the evening now.");
  });

  it("makes a single repeating check-in Gentle", () => {
    const fewer = fewerCheckins(plan("wont_let_go", ["evening"]));
    expect(fewer.plan).toEqual(plan("gentle", ["evening"]));
    expect(fewer.text).toBe("Okay, I’ll check in once in the evening, with no repeats.");
  });

  it("changes nothing when it's one Gentle check-in already", () => {
    expect(fewerCheckins(plan("gentle", ["morning"]))).toEqual({ plan: plan("gentle", ["morning"]), text: "You’re down to one check-in a day already, in the morning." });
  });

  it("\"Yes, start Monday\" is one Gentle check-in in the evening", () => {
    expect(freshStart(plan("persistent", ["morning", "commute"]))).toEqual(plan("gentle", ["evening"]));
  });
});

describe("the Sunday letter's words", () => {
  const facts = { sunday: "2026-12-13", currency: "GHS", daysCheckedIn: 23, leftMinor: 124_000, comingUp: { name: "Rent", minor: 90_000, currency: "GHS", date: "2027-01-01" } };

  it("after an empty week: a quiet week, and an offer to start fresh", () => {
    expect(weeklyLetter({ ...facts, logged: 0 })).toEqual({
      intro: "Your week, 7 to 13 December. Nothing logged, and that’s okay. Here’s where things stand:",
      card: {
        weekOf: "Week of 7 December",
        title: "A quiet week",
        rows: [
          { label: "Logged", value: "Nothing" },
          { label: "Days checked in", value: "23" },
          { label: "Left in your budgets", value: "GHS 1,240" },
          { label: "Coming up", value: "Rent · GHS 900 on 1 Jan" },
        ],
      },
      followUp: "Want to start fresh tomorrow? I’ll check in once, in the evening.",
    });
  });

  it("after a busy week: what they logged, and no offer", () => {
    const letter = weeklyLetter({ ...facts, sunday: "2026-12-06", logged: 12, leftMinor: null, comingUp: null });
    expect(letter).toEqual({
      intro: "Your week, 30 November to 6 December. You logged 12 payments. Here’s where things stand:",
      card: { weekOf: "Week of 30 November", title: "Your week", rows: [{ label: "Logged", value: "12 payments" }, { label: "Days checked in", value: "23" }] },
      followUp: null,
    });
  });

  it("keeps to one push a day on the ladder, and none once quiet", () => {
    expect(letterPushes({ kind: "normal" }, true)).toBe(true);
    expect(letterPushes({ kind: "step", step: "plain" }, false)).toBe(true);
    expect(letterPushes({ kind: "step", step: "plain" }, true)).toBe(false);
    expect(letterPushes({ kind: "step", step: "control" }, false)).toBe(false);
    expect(letterPushes({ kind: "quiet" }, false)).toBe(false);
  });
});

describe("the ladder and the letter on an ephemeral synthetic PostgreSQL", () => {
  const settings = {} as SupabaseSettings;
  const OWNER = "00000000-0000-4000-8000-0000000000c7";
  let db: PGlite;
  let push: ReturnType<typeof vi.fn<NonNullable<NonNullable<CheckinSenders["push"]>["send"]>>>;
  const senders = (): CheckinSenders => ({ telegram: null, push: { config: { publicKey: "p", privateKey: "k", subject: "mailto:alfred@example.invalid" }, send: push } });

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
    await db.exec("delete from public.transactions; delete from public.bills; delete from public.budgets; delete from auth.users;");
    await db.query("insert into auth.users(id,email) values($1::uuid,'ama@example.invalid')", [OWNER]);
    // Accra is on UTC all year, so local times read as UTC.
    await db.query("update public.profiles set preferred_name='Ama', timezone='Africa/Accra', currency='GHS', created_at='2026-10-01T09:00:00Z' where id=$1::uuid", [OWNER]);
    await db.query("update public.reminder_preferences set morning_enabled=true, morning_minute=480, commute_enabled=false, evening_enabled=true, evening_minute=1200, reminder_strength='persistent' where owner_id=$1::uuid", [OWNER]);
    await db.query("insert into public.push_subscriptions(owner_id,endpoint_hash,subscription) values($1::uuid,$2,$3::jsonb)", [OWNER, "b".repeat(64), JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/synthetic", keys: { p256dh: "p", auth: "a" } })]);
    push = vi.fn<NonNullable<NonNullable<CheckinSenders["push"]>["send"]>>(async () => new Response(null, { status: 201 }));
    mocks.query.mockReset();
    mocks.query.mockImplementation(async (_configuration, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
  });
  afterAll(async () => { await db?.close(); });

  const spend = (createdAt: string, date: string, description: string, amount: number, category = "Food") => db.query(
    `insert into public.transactions(transaction_id,created_at,transaction_date,user_id,owner_id,type,amount,currency,category,description,status,updated_at,source_update_id)
     values(gen_random_uuid(),$2::timestamptz,$3::date,$1::text,$1::uuid,'expense',$4,'GHS',$5,$6,'active',$2::timestamptz,'synthetic')`,
    [OWNER, createdAt, date, amount, category, description],
  );
  const say = async (at: string, body: string) => {
    const conversation = (await db.query<{ id: string }>("select id::text from public.conversations where owner_id=$1::uuid", [OWNER])).rows[0].id;
    await db.query("insert into public.messages(conversation_id,owner_id,channel,role,body,created_at) values($1::uuid,$2::uuid,'web','user',$3,$4::timestamptz)", [conversation, OWNER, body, at]);
  };
  const nothingOn = (date: string) => db.query("insert into public.checkin_nothing_logged(owner_id,local_date,slot) values($1::uuid,$2::date,'evening')", [OWNER, date]);

  /** Runs the scheduler every 15 minutes through one local day and returns the pushes it sent. */
  const runDay = async (date: string) => {
    const before = push.mock.calls.length;
    for (let minute = 0; minute < 24 * 60; minute += 15) {
      const now = new Date(`${date}T00:00:00Z`);
      now.setUTCMinutes(minute + 1);
      await deliverCheckins({ settings, now, senders: senders() });
    }
    return push.mock.calls.slice(before).map((call) => ({ title: call[4], text: call[2], extras: call[6] }));
  };

  it("counts every day they logged, wrote or answered, not a streak", async () => {
    await spend("2026-11-02T08:00:00Z", "2026-11-02", "Waakye", 15);
    await spend("2026-11-02T13:00:00Z", "2026-11-02", "Lunch", 30);
    await spend("2026-11-09T19:00:00Z", "2026-11-09", "Dinner", 60);
    await nothingOn("2026-11-15");
    await say("2026-11-20T10:00:00Z", "how much this week?");
    // A spend saved later for an earlier day counts on the day it was logged.
    await spend("2026-11-21T09:00:00Z", "2026-11-18", "Bread", 10);
    // Savings logged is still logging.
    await spend("2026-11-22T09:00:00Z", "2026-11-22", "Susu", 100, "Savings");
    expect(await daysCheckedIn(settings, OWNER, "Africa/Accra")).toBe(6);
  });

  it("walks the ladder: one push a day from day 3, then quiet after day 14 until they come back", async () => {
    await spend("2026-11-26T13:00:00Z", "2026-11-26", "Chop Bar", 96);
    // Last active on Monday 30 November.
    await spend("2026-11-30T12:00:00Z", "2026-11-30", "Bread", 10);

    // Days 1 and 2: as always, with repeats.
    for (const date of ["2026-12-01", "2026-12-02"]) {
      const pushes = await runDay(date);
      expect(pushes.length).toBeGreaterThan(2);
      expect(pushes[0]).toMatchObject({ title: "Morning check-in", extras: undefined });
    }
    // Day 3, Thursday: something of theirs from last Thursday, once, at the evening check-in.
    expect(await runDay("2026-12-03")).toEqual([{
      title: "Same as last Thursday?", text: "Last Thursday you spent GHS 96 at Chop Bar.",
      extras: { actions: [{ action: "again", title: "Log GHS 96 again" }, { action: "nothing", title: "Nothing today" }], say: "Chop Bar 96", gentle: true },
    }]);
    expect((await runDay("2026-12-04")).map((item) => item.title)).toEqual(["A quicker way to log"]);
    expect((await runDay("2026-12-05")).map((item) => item.title)).toEqual(["Evening check-in"]);
    expect((await runDay("2026-12-06")).map((item) => item.title)).toEqual(["Am I checking in too often?"]);
    for (const date of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]) {
      expect((await runDay(date)).map((item) => item.title), date).toEqual(["Evening check-in"]);
    }
    expect(await runDay("2026-12-14")).toMatchObject([{ title: "I’ll go quiet for now", text: "Whenever you’re ready, just tell me what you spent. Your budgets will be right here." }]);
    expect(await runDay("2026-12-15")).toEqual([]);
    expect(await runDay("2026-12-16")).toEqual([]);

    // Writing to Alfred is coming back: check-ins resume as usual that evening.
    await say("2026-12-17T10:00:00Z", "hi");
    const back = await runDay("2026-12-17");
    expect(back.length).toBeGreaterThan(2);
    expect(back.every((item) => item.title === "Evening check-in" && item.extras === undefined)).toBe(true);
  }, 60_000);

  it("starts over on \"Keep checking in\"", async () => {
    await spend("2026-11-30T12:00:00Z", "2026-11-30", "Bread", 10);
    expect(await runDay("2026-12-15")).toEqual([]);
    await resumeCheckins(settings, OWNER, new Date("2026-12-15T12:00:00Z"));
    expect((await runDay("2026-12-15")).length).toBeGreaterThan(2);
    // Two full quiet days later the ladder begins again from day 3.
    expect((await runDay("2026-12-18")).map((item) => item.title)).toEqual(["A quicker way to log"]);
  }, 30_000);

  it("gives the tip on day 3 without a spend from a week ago, and doesn't repeat it on day 4", async () => {
    await spend("2026-11-30T12:00:00Z", "2026-11-30", "Bread", 10);
    expect((await runDay("2026-12-03")).map((item) => item.title)).toEqual(["A quicker way to log"]);
    expect((await runDay("2026-12-04")).map((item) => item.title)).toEqual(["Evening check-in"]);
  }, 30_000);

  it("sends nothing from the ladder during quiet hours", async () => {
    await spend("2026-11-30T12:00:00Z", "2026-11-30", "Bread", 10);
    await db.query("update public.reminder_preferences set morning_minute=390, evening_minute=1350 where owner_id=$1::uuid", [OWNER]);
    expect(await runDay("2026-12-05")).toEqual([]);
    // With a check-in in the day, the ladder uses that one instead.
    await db.query("update public.reminder_preferences set morning_minute=480 where owner_id=$1::uuid", [OWNER]);
    const pushes = await runDay("2026-12-07");
    expect(pushes.map((item) => item.title)).toEqual(["Morning check-in"]);
  }, 30_000);

  it("fills the full-screen check-in from their own books", async () => {
    await db.query("update public.reminder_preferences set reminder_strength='wont_let_go' where owner_id=$1::uuid", [OWNER]);
    for (const day of ["2026-11-24", "2026-11-26", "2026-11-28"]) await spend(`${day}T08:10:00Z`, day, "Waakye", 15);
    for (const day of ["2026-11-24", "2026-11-26"]) {
      await spend(`${day}T08:00:00Z`, day, "Susu", 50, "Savings");
      await spend(`${day}T08:05:00Z`, day, "T-bill", 200, "Investment");
      await spend(`${day}T15:00:00Z`, day, "Lunch", 30);
    }
    await spend("2026-12-01T07:30:00Z", "2026-12-01", "Bread", 12.5);
    await deliverCheckins({ settings, now: new Date("2026-12-01T08:01:00Z"), senders: senders() });
    expect(await pendingCheckin(settings, OWNER, new Date("2026-12-01T08:05:00Z"))).toMatchObject({
      slot: "morning",
      stats: { loggedToday: "GHS 12.50", daysCheckedIn: 4, usual: [{ label: "Waakye · GHS 15", say: "Waakye 15" }] },
    });
  });

  const letters = async () => (await db.query<{ body: string; intent: string; meta: { weekly?: unknown } | null }>(
    "select body, intent, meta from public.messages where owner_id=$1::uuid and role='assistant' order by created_at, intent = 'weekly:fresh'", [OWNER])).rows;
  const sunday = (time: string) => new Date(`2026-12-06T${time}:00Z`);

  it("posts the letter and one push on Sunday at 7 PM after an empty week, once however often it runs", async () => {
    await spend("2026-11-20T12:00:00Z", "2026-11-20", "Bread", 10);
    // An answered quiet day: nothing logged this week, but they checked in on Saturday.
    await nothingOn("2026-12-05");
    const log = createSupabaseMessageLog(settings);
    expect(await deliverWeeklyLetters({ settings, now: sunday("18:59"), senders: senders(), log })).toEqual({ sent: 0 });
    expect(await letters()).toEqual([]);

    expect(await deliverWeeklyLetters({ settings, now: sunday("19:01"), senders: senders(), log })).toEqual({ sent: 1 });
    expect(await deliverWeeklyLetters({ settings, now: sunday("19:16"), senders: senders(), log })).toEqual({ sent: 0 });
    expect(await letters()).toEqual([
      {
        body: "Your week, 30 November to 6 December. Nothing logged, and that’s okay. Here’s where things stand:",
        intent: "weekly:letter",
        meta: { weekly: { card: { weekOf: "Week of 30 November", title: "A quiet week", rows: [{ label: "Logged", value: "Nothing" }, { label: "Days checked in", value: "2" }] } } },
      },
      { body: "Want to start fresh tomorrow? I’ll check in once, in the evening.", intent: "weekly:fresh", meta: { weekly: { fresh: true } } },
    ]);
    expect(push).toHaveBeenCalledOnce();
    expect(push.mock.calls[0].slice(2)).toEqual([
      "Your week, 30 November to 6 December. Nothing logged, and that’s okay.", undefined, "Your week", false, { actions: [], letter: true },
    ]);
    // Not on Monday.
    expect(await deliverWeeklyLetters({ settings, now: new Date("2026-12-07T19:01:00Z"), senders: senders(), log })).toEqual({ sent: 0 });
  });

  it("sums up a busy week with budgets and the next bill, without the offer", async () => {
    await spend("2026-12-01T12:00:00Z", "2026-12-01", "Lunch", 60);
    await spend("2026-12-03T12:00:00Z", "2026-12-03", "Dinner", 40);
    await spend("2026-12-04T12:00:00Z", "2026-12-04", "Susu", 300, "Savings");
    await db.query("insert into public.budgets(owner_id,user_id,budget_id,period,category,amount,currency,created_at,updated_at) values($1::uuid,$1::text,'b-food','2026-12','Food',500,'GHS','2026-11-30T09:00:00Z','2026-11-30T09:00:00Z')", [OWNER]);
    await db.query("insert into public.bills(owner_id,name,next_date,amount,currency,cadence) values($1::uuid,'Rent','2026-11-01',900,'GHS','monthly'),($1::uuid,'Netflix','2027-02-01',100,'GHS','once')", [OWNER]);
    await deliverWeeklyLetters({ settings, now: sunday("19:30"), senders: senders(), log: createSupabaseMessageLog(settings) });
    expect(await letters()).toEqual([{
      body: "Your week, 30 November to 6 December. You logged 3 payments. Here’s where things stand:",
      intent: "weekly:letter",
      meta: { weekly: { card: { weekOf: "Week of 30 November", title: "Your week", rows: [
        { label: "Logged", value: "3 payments" },
        { label: "Days checked in", value: "3" },
        { label: "Left in your budgets", value: "GHS 400" },
        { label: "Coming up", value: "Rent · GHS 900 on 1 Jan" },
      ] } } },
    }]);
  });

  it("still writes once they've gone quiet, without a push", async () => {
    await spend("2026-11-10T12:00:00Z", "2026-11-10", "Bread", 10);
    expect(await deliverWeeklyLetters({ settings, now: sunday("19:01"), senders: senders(), log: createSupabaseMessageLog(settings) })).toEqual({ sent: 0 });
    expect(await letters()).toHaveLength(2);
    expect(push).not.toHaveBeenCalled();
  });
});
