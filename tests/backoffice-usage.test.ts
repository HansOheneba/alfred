import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));

import { loadUsage, parseUsageRange, rangeStart } from "@/lib/backoffice/usage";
import type { SupabaseSettings } from "@/lib/config";
import { addPerson, hasPglite, migratedDatabase, type Database } from "./backoffice-db";

const NOW = new Date("2026-12-03T12:00:00Z");
const AMA = "00000000-0000-4000-8000-0000000000d1";
const KOJO = "00000000-0000-4000-8000-0000000000d2";

describe("the usage range", () => {
  it("reads 7d, 30d or all from the query string, and the last 30 days otherwise", () => {
    expect(parseUsageRange("7d")).toBe("7d");
    expect(parseUsageRange("all")).toBe("all");
    expect(parseUsageRange("forever")).toBe("30d");
    expect(parseUsageRange(undefined)).toBe("30d");
  });

  it("starts at midnight on the first day of the range", () => {
    expect(rangeStart("7d", NOW)?.toISOString()).toBe("2026-11-27T00:00:00.000Z");
    expect(rangeStart("1d", NOW)?.toISOString()).toBe("2026-12-03T00:00:00.000Z");
    expect(rangeStart("all", NOW)).toBeNull();
  });
});

describe.skipIf(!hasPglite)("usage on an ephemeral PostgreSQL", () => {
  let db: Database;
  beforeAll(async () => {
    db = await migratedDatabase();
    await addPerson(db, AMA, "ama@example.com", "Ama Mensah", "2026-11-10T09:00:00Z");
    await addPerson(db, KOJO, "kojo@example.com", "Kojo Annan", "2026-12-01T09:00:00Z");
    await db.query("insert into public.waitlist (email, invited_at, account_created_at) values ('ama@example.com', '2026-11-09T09:00:00Z', '2026-11-10T09:00:00Z'), ('kojo@example.com', '2026-11-30T09:00:00Z', '2026-12-01T09:00:00Z'), ('esi@example.com', '2026-12-02T09:00:00Z', null), ('nana@example.com', null, null)");
    await db.query("update public.profiles set onboarded_at = created_at + interval '5 minutes'");
    await db.query("insert into public.conversations (owner_id) values ($1), ($2) on conflict do nothing", [AMA, KOJO]);
    const message = (owner: string, channel: string, role: string, at: string) => db.query(
      "insert into public.messages (conversation_id, owner_id, channel, role, body, created_at) select id, $1, $2, $3, 'Spent 40 on lunch', $4 from public.conversations where owner_id = $1", [owner, channel, role, at]);
    await message(AMA, "web", "user", "2026-11-18T10:00:00Z"); // week two for Ama
    await message(AMA, "web", "user", "2026-12-02T10:00:00Z");
    await message(AMA, "telegram", "user", "2026-12-03T08:00:00Z");
    await message(AMA, "web", "assistant", "2026-12-03T08:00:01Z");
    await message(KOJO, "web", "user", "2026-12-03T09:00:00Z");
    await db.query(`insert into public.transactions (transaction_id, created_at, transaction_date, user_id, type, amount, currency, category, description, status, updated_at, source_update_id)
      values (gen_random_uuid(), '2026-12-02T10:00:00Z', '2026-12-02', $1, 'expense', 40, 'GHS', 'Food', 'Lunch', 'active', now(), 'u1'),
             (gen_random_uuid(), '2026-12-02T11:00:00Z', '2026-12-02', $1, 'expense', 10, 'GHS', 'Food', 'Gum', 'deleted', now(), 'u2')`, [AMA]);
    await db.query("insert into public.corrections (owner_id, kind, proposed, created_at) values ($1, 'yes', '{}', $2), ($1, 'yes', '{}', $2), ($1, 'yes', '{}', $2), ($1, 'edit', '{}', $2)", [AMA, "2026-12-02T10:00:00Z"]);
    await db.query("insert into public.turn_traces (owner_id, channel, latency_ms, proposed, refused, created_at) values ($1, 'web', 2000, true, false, $2), ($1, 'web', 3000, false, false, $2)", [AMA, "2026-12-02T10:00:00Z"]);
    await db.query(`insert into public.model_calls (owner_id, purpose, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, outcome, created_at) values
      ($1, 'chat', 'claude-haiku-5-5', 1000000, 1000000, 0, 0, 'ok', '2026-12-02T10:00:00Z'),
      ($1, 'voice', 'claude-sonnet-5-5', 0, 0, 0, 1000000, 'ok', '2026-12-03T10:00:00Z'),
      ($1, 'chat', 'claude-haiku-5-5', 0, 0, 0, 0, 'timeout', '2026-12-03T10:00:00Z'),
      ($2, 'chat', 'claude-haiku-5-5', 1000000, 0, 0, 0, 'ok', '2026-11-20T10:00:00Z')`, [AMA, KOJO]);
    await db.query("insert into public.team_members (profile_id) values ($1)", [KOJO]);
    await db.query("insert into public.team_log (actor_id, kind, subject, detail, created_at) values ($1, 'let_in', 'esi@example.com', '{\"emailed\": false}', '2026-12-02T09:00:00Z')", [KOJO]);

    // A reader that can see everything except what people wrote and how much money moved, so any
    // query reading messages.body, a transaction's amount or description, or a bank text's amount or words fails.
    await db.exec(`create role usage_reader bypassrls;
      grant usage on schema public, auth to usage_reader;
      grant select on all tables in schema public to usage_reader;
      grant select on auth.users to usage_reader;
      revoke select on public.messages, public.transactions, public.bank_messages from usage_reader;
      grant select (id, conversation_id, owner_id, channel, role, created_at) on public.messages to usage_reader;
      do $$ declare cols text; begin
        select string_agg(quote_ident(column_name), ', ') into cols from information_schema.columns
          where table_schema = 'public' and table_name = 'transactions' and column_name not in ('amount', 'description');
        execute format('grant select (%s) on public.transactions to usage_reader', cols);
      end $$;
      grant select (id, owner_id, status, created_at) on public.bank_messages to usage_reader;`);
    mocks.query.mockImplementation(async (_settings: unknown, sql: string, args: unknown[] = []) => {
      await db.exec("set role usage_reader");
      try { return (await db.query(sql, args)).rows; } finally { await db.exec("reset role"); }
    });
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  it("counts people, messages and things logged, reading no one's words", async () => {
    for (const words of ["select body from public.messages", "select amount from public.transactions", "select description from public.transactions", "select amount from public.bank_messages", "select raw from public.bank_messages"]) {
      await expect(db.exec(`set role usage_reader; ${words};`)).rejects.toThrow(/permission denied/);
      await db.exec("reset role");
    }
    const report = await loadUsage({} as SupabaseSettings, "7d", NOW);
    if (report.scope.kind !== "everyone") throw new Error("expected everyone");
    expect(report.scope.tiles).toEqual({ people: 2, activeToday: 2, activeThisWeek: 2, messages: 3, logged: 1 });
    const nextDay = await loadUsage({} as SupabaseSettings, "7d", new Date("2026-12-04T12:00:00Z"));
    if (nextDay.scope.kind !== "everyone") throw new Error("expected everyone");
    expect(nextDay.scope.tiles.activeToday).toBe(0);
    expect(report.messagesPerDay).toHaveLength(7);
    expect(report.messagesPerDay.at(-1)).toEqual({ label: "2026-12-03", values: [1, 1] });
    expect(report.messagesPerDay.at(-2)).toEqual({ label: "2026-12-02", values: [1, 0] });
  });

  it("follows people from the waitlist to their second week", async () => {
    const { scope } = await loadUsage({} as SupabaseSettings, "30d", NOW);
    if (scope.kind !== "everyone") throw new Error("expected everyone");
    expect(scope.funnel.map((step) => step.count)).toEqual([3, 2, 2, 1, 1]);
  });

  it("shows readings, replies and what went wrong as shares and counts", async () => {
    const report = await loadUsage({} as SupabaseSettings, "30d", NOW);
    expect(report.readings).toEqual({ accepted: 0.75, changed: 0.25, undone: 0 });
    expect(report.replies).toEqual({ turns: 2, averageMs: 2500, askedToCheck: 0.5, refused: 0 });
    expect(report.wentWrong).toEqual({ tooLong: 1, busy: 0, outOfCredit: 0, unreadBankTexts: 0, unsentEmails: 1 });
  });

  it("works out model spend from tokens, by month, range, model, purpose and person", async () => {
    const week = await loadUsage({} as SupabaseSettings, "7d", NOW);
    // Haiku: 1M in ($0.10) + 1M out ($0.50); Sonnet: 1M cache reads at 0.1 × $2.
    expect(week.model.spentInRange).toBeCloseTo(0.8, 10);
    // Kojo's November call isn't this month.
    if (week.scope.kind !== "everyone") throw new Error("expected everyone");
    expect(week.scope.spentThisMonth).toBeCloseTo(0.8, 10);
    expect(week.scope.limit).toBe(20);
    expect(week.model.calls).toBe(3);
    expect(week.model.carefulShare).toBeCloseTo(1 / 3, 10);
    expect(week.model.cacheShare).toBeCloseTo(0.5, 10);
    expect(week.model.spendPerDay.at(-1)?.values[1]).toBeCloseTo(0.2, 10);
    expect(Object.fromEntries(week.model.byPurpose.map((item) => [item.purpose, Number(item.cost.toFixed(4))]))).toEqual({ chat: 0.6, bank_text: 0, screenshot: 0, voice: 0.2 });
    const month = await loadUsage({} as SupabaseSettings, "30d", NOW);
    expect(month.model.spentInRange).toBeCloseTo(0.9, 10);
    if (month.scope.kind !== "everyone") throw new Error("expected everyone");
    const ama = month.scope.people.find((person) => person.id === AMA)!;
    expect(ama).toMatchObject({ name: "Ama Mensah", messages: 3, logged: 1 });
    expect(ama.cost).toBeCloseTo(0.8, 10);
  });

  it("narrows everything to one person, with their dates and no one else's numbers", async () => {
    const report = await loadUsage({} as SupabaseSettings, "30d", NOW, AMA);
    expect(report.names).toEqual([{ id: AMA, name: "Ama Mensah" }, { id: KOJO, name: "Kojo Annan" }]);
    expect(report.scope).toEqual({
      kind: "person", id: AMA, name: "Ama Mensah", email: "ama@example.com", joined: "2026-11-10T09:00:00.000Z", lastActive: "2026-12-03T08:00:00.000Z",
      messages: 3, logged: 1,
      steps: [
        { label: "Invited", at: "2026-11-09T09:00:00.000Z" },
        { label: "Made an account", at: "2026-11-10T09:00:00.000Z" },
        { label: "Finished setup", at: "2026-11-10T09:05:00.000Z" },
        { label: "Logged something", at: "2026-12-02T10:00:00.000Z" },
        { label: "Came back in week two", at: "2026-11-18T10:00:00.000Z" },
      ],
    });
    // Kojo's message and model call are left out.
    expect(report.messagesPerDay.reduce((sum, bar) => sum + bar.values[0] + bar.values[1], 0)).toBe(3);
    expect(report.model.spentInRange).toBeCloseTo(0.8, 10);
    expect(report.model.calls).toBe(3);
    expect(report.readings).toEqual({ accepted: 0.75, changed: 0.25, undone: 0 });
    expect(report.replies.turns).toBe(2);
    // The waitlist email that didn't send was Esi's, not Ama's.
    expect(report.wentWrong.unsentEmails).toBe(0);
    // Nothing about money or what they wrote comes back.
    expect(JSON.stringify(report)).not.toMatch(/lunch|Lunch|"amount"|GHS/);

    const kojo = await loadUsage({} as SupabaseSettings, "30d", NOW, KOJO);
    expect(kojo.scope).toMatchObject({ kind: "person", messages: 1, logged: 0 });
    expect(kojo.model.spentInRange).toBeCloseTo(0.1, 10);
    expect(kojo.replies.turns).toBe(0);
  });

  it("shows everyone when the person isn't someone with an account", async () => {
    for (const id of ["not-a-person", "00000000-0000-4000-8000-0000000000ff"]) {
      expect((await loadUsage({} as SupabaseSettings, "7d", NOW, id)).scope.kind).toBe("everyone");
    }
  });

  it("buckets all time by week", async () => {
    const report = await loadUsage({} as SupabaseSettings, "all", NOW);
    expect(report.messagesPerDay[0].label).toBe("2026-11-09");
    expect(report.messagesPerDay.reduce((sum, bar) => sum + bar.values[0] + bar.values[1], 0)).toBe(4);
  });
});
