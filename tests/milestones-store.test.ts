import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import type { SupabaseSettings } from "@/lib/config";
import { checkInToday, loadMilestones, loggedForYouToday, saveMilestonesOn, stampToday } from "@/lib/milestones/store";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
const settings = {} as SupabaseSettings;
const OWNER = "00000000-0000-4000-8000-0000000000a7";
const TZ = "Africa/Accra";
// Mon 16, Tue 17 and Wed 18 Nov 2026, mid-morning in Accra.
const day = (date: string) => new Date(`${date}T10:00:00Z`);

describe("Milestones storage", () => {
  let db: PGlite;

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
    await db.exec("delete from public.transactions; delete from public.milestone_days; delete from public.reminder_preferences; delete from auth.users;");
    await db.query("insert into auth.users(id,email) values($1::uuid,'ama@example.invalid')", [OWNER]);
    mocks.query.mockReset();
    mocks.query.mockImplementation(async (_configuration, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
  });
  afterAll(async () => { await db?.close(); });

  it("stamps a day once, and only the first check-in of the day brings a card", async () => {
    expect(await stampToday(settings, OWNER, TZ, day("2026-11-16"), "log")).toMatchObject({ kind: "week", title: "1 of 7 days this week" });
    expect(await stampToday(settings, OWNER, TZ, day("2026-11-16"), "nothing")).toBeNull();
    expect(await stampToday(settings, OWNER, TZ, day("2026-11-17"), "nothing")).toMatchObject({ title: "2 of 7 days this week" });
    expect(await stampToday(settings, OWNER, TZ, day("2026-11-18"), "looks_right")).toMatchObject({ kind: "goal", badge: "first_week" });
    expect((await loadMilestones(settings, OWNER, TZ, day("2026-11-18")))?.goalReached).toBe(true);
  });

  it("keeps counting quietly while switched off, and comes back where it was", async () => {
    await saveMilestonesOn(settings, OWNER, false);
    expect(await stampToday(settings, OWNER, TZ, day("2026-11-16"), "log")).toBeNull();
    expect(await loadMilestones(settings, OWNER, TZ, day("2026-11-16"))).toBeNull();
    await saveMilestonesOn(settings, OWNER, true);
    expect((await loadMilestones(settings, OWNER, TZ, day("2026-11-16")))?.daysThisWeek).toBe(1);
  });

  it("puts the card in chat once a day", async () => {
    const log = new MemoryMessageLog();
    await checkInToday(settings, { ownerId: OWNER, timezone: TZ, now: day("2026-11-16"), source: "nothing", log });
    await checkInToday(settings, { ownerId: OWNER, timezone: TZ, now: day("2026-11-16"), source: "log", log });
    const posted = await log.listRecent(OWNER, 10);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ role: "assistant", intent: "milestone:week", milestone: { title: "1 of 7 days this week" } });
  });

  it("lists only today's payments logged from bank texts", async () => {
    const add = (source: string, date: string) => db.query(`insert into public.transactions(transaction_id,created_at,transaction_date,user_id,owner_id,type,amount,currency,category,description,status,updated_at,source_update_id)
      values(gen_random_uuid(),$3::timestamptz,$2::date,$1::text,$1::uuid,'expense',48,'GHS','Transport','Bolt','active',now(),$4)`, [OWNER, date, `${date}T08:40:00Z`, source]);
    await add("bank:1", "2026-11-18");
    await add("update:9:0", "2026-11-18");
    await add("bank:2", "2026-11-17");
    expect(await loggedForYouToday(settings, OWNER, TZ, day("2026-11-18"))).toEqual([
      expect.objectContaining({ description: "Bolt", amount: "48.00", currency: "GHS", type: "expense", time: "8:40 AM" }),
    ]);
  });

  it("starts over when they delete their data", async () => {
    await stampToday(settings, OWNER, TZ, day("2026-11-16"), "log");
    await db.query("select public.alfred_delete_owner_data($1::uuid)", [OWNER]);
    expect((await db.query("select 1 from public.milestone_days")).rows).toHaveLength(0);
  });
});
