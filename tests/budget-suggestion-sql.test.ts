import { readdirSync, readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { SupabaseSettings } from "@/lib/config";
import { NOT_SUGGESTED, OFFER_ENOUGH_SPENDS, OFFER_MIN_DAYS, OFFER_MIN_SPENDS, OFFER_QUIET_DAYS, OFFER_WINDOW_DAYS, chosenTracked } from "@/lib/finance/budget-offer";

const io = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: io.query }));

const OWNER = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const settings = {} as SupabaseSettings;
const TODAY = "2026-12-10";
const NOW = new Date(`${TODAY}T09:00:00Z`);
let db: PGlite;
let n = 0;

async function spend(owner: string, date: string, category: string, amount = 40, currency = "PLN") {
  n += 1;
  await db.query(
    `insert into public.transactions (transaction_id, created_at, transaction_date, user_id, owner_id, type, amount, currency, category, description, payment_method, notes, status, updated_at, source_update_id)
     values (gen_random_uuid(), now(), $2::date, $1::text, $1::uuid, 'expense', $4::numeric, $5, $3, $3, '', '', 'active', now(), $6)`,
    [owner, date, category, amount, currency, `t:${n}`],
  );
}

async function candidates(owner = OWNER, now = NOW, today = TODAY) {
  const { CANDIDATES_SQL } = await import("@/lib/web/chat-budget-offers");
  const quiet = new Date(now.getTime() - OFFER_QUIET_DAYS * 86_400_000).toISOString();
  return (await db.query<{ category: string }>(CANDIDATES_SQL, [owner, today, quiet, today.slice(0, 7), OFFER_MIN_DAYS, OFFER_WINDOW_DAYS, OFFER_MIN_SPENDS, OFFER_ENOUGH_SPENDS, NOT_SUGGESTED, "PLN"])).rows.map((row) => row.category);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
  for (const file of readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql") && !/ \d+\.sql$/.test(name)).sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  await db.query("insert into auth.users(id) values($1::uuid),($2::uuid)", [OWNER, OTHER]);
  await db.query("insert into public.profiles(id) values($1::uuid),($2::uuid) on conflict do nothing", [OWNER, OTHER]);
  io.query.mockImplementation(async (_settings: SupabaseSettings, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
}, 60_000);
beforeEach(async () => { await db.exec("delete from public.transactions; delete from public.budgets; delete from public.tracked_categories;"); });
afterAll(async () => { await db.close(); });

describe("which categories have earned a budget suggestion", () => {
  it("after about a week of logging, three spends in a category are enough", async () => {
    await spend(OWNER, "2026-12-03", "Transport");
    for (const day of ["2026-12-05", "2026-12-07", "2026-12-09"]) await spend(OWNER, day, "Food");
    // Someone else's spending never counts.
    for (const day of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]) await spend(OTHER, day, "Utilities");
    expect(await candidates()).toEqual(["Food"]);
    // The day before the week is up, three aren't enough yet.
    expect(await candidates(OWNER, new Date("2026-12-09T09:00:00Z"), "2026-12-09")).toEqual([]);
  });

  it("a category with five entries doesn't wait for the week, and the busiest comes first", async () => {
    for (let i = 0; i < 5; i += 1) await spend(OWNER, TODAY, "Food");
    for (let i = 0; i < 6; i += 1) await spend(OWNER, TODAY, "Transport");
    for (let i = 0; i < 4; i += 1) await spend(OWNER, TODAY, "Utilities");
    expect(await candidates()).toEqual(["Transport", "Food"]);
  });

  it("leaves out money that isn't a budget's, other currencies and categories with a budget this month", async () => {
    for (const category of ["Investment", "Savings", "Misc", "Food", "Transport"]) for (let i = 0; i < 5; i += 1) await spend(OWNER, TODAY, category);
    for (let i = 0; i < 5; i += 1) await spend(OWNER, TODAY, "Utilities", 12, "USD");
    await db.query("insert into public.budgets (budget_id, user_id, owner_id, period, category, amount, currency, created_at, updated_at) values ('b-food', $1::text, $1::uuid, '2026-12', 'Food', 500, 'PLN', now(), now())", [OWNER]);
    expect(await candidates()).toEqual(["Transport"]);
  });
});

describe("keeping a suggestion's state", () => {
  it("watches a category for a suggestion without making it one they chose, offers once, rests after not now", async () => {
    const { createSupabaseTrackedStore } = await import("@/lib/finance/tracked-store");
    const store = createSupabaseTrackedStore(settings);
    for (let i = 0; i < 5; i += 1) await spend(OWNER, TODAY, "Food");
    await db.query("insert into public.tracked_categories (owner_id, category) values ($1::uuid, 'Rent & home')", [OWNER]);

    await store.suggest(OWNER, ["Food", "Rent & home"], NOW);
    const list = await store.list(OWNER);
    expect(list).toEqual([{ category: "Food", offerShownAt: null, offerDismissedAt: null, suggested: true }, { category: "Rent & home", offerShownAt: null, offerDismissedAt: null }]);
    expect(chosenTracked(list).map((item) => item.category)).toEqual(["Rent & home"]);

    expect(await store.claimChatOffers(OWNER, ["Food"], NOW)).toEqual(["Food"]);
    // Shown and not answered: not a candidate, and can't be claimed again.
    expect(await candidates()).toEqual([]);
    expect(await store.claimChatOffers(OWNER, ["Food"], new Date("2027-03-01T09:00:00Z"))).toEqual([]);

    expect(await store.dismiss(OWNER, "Food", new Date("2026-12-10T09:05:00Z"))).toBe(true);
    for (let i = 0; i < 5; i += 1) await spend(OWNER, "2027-01-05", "Food");
    expect(await candidates(OWNER, new Date("2027-01-05T09:00:00Z"), "2027-01-05")).toEqual([]);
    expect(await store.claimChatOffers(OWNER, ["Food"], new Date("2027-01-05T09:00:00Z"))).toEqual([]);
    // Thirty days after not now, it can be suggested again.
    for (let i = 0; i < 5; i += 1) await spend(OWNER, "2027-01-10", "Food");
    expect(await candidates(OWNER, new Date("2027-01-10T09:00:00Z"), "2027-01-10")).toEqual(["Food"]);
    expect(await store.claimChatOffers(OWNER, ["Food"], new Date("2027-01-10T09:00:00Z"))).toEqual(["Food"]);
  });

  it("still lists tracked categories, and makes no suggestion, before the new column's migration has run", async () => {
    const { createSupabaseTrackedStore } = await import("@/lib/finance/tracked-store");
    const store = createSupabaseTrackedStore(settings);
    await db.exec("begin; alter table public.tracked_categories drop column suggested_at;");
    // The missing column is not an error for the person: there is simply no suggestion yet.
    await expect(store.suggest(OWNER, ["Food"], NOW)).resolves.toBeUndefined();
    // That failed statement ended this transaction, so start it over for the read.
    await db.exec("rollback; begin; alter table public.tracked_categories drop column suggested_at;");
    await db.query("insert into public.tracked_categories (owner_id, category) values ($1::uuid, 'Rent & home')", [OWNER]);
    expect(await store.list(OWNER)).toEqual([{ category: "Rent & home", offerShownAt: null, offerDismissedAt: null }]);
    await db.exec("rollback");
  });
});
