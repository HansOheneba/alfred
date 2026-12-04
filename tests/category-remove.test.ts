import { readdirSync, readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { SupabaseSettings } from "@/lib/config";
import { mergeTargets, removeCategoryFor } from "@/lib/finance/category-remove";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { FinanceStore } from "@/lib/finance/store";
import { profile } from "./helpers";

const io = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: io.query }));

const NOW = new Date("2026-12-01T19:00:00.000Z");
const AT = NOW.toISOString();

/** A person with a mistaken "QA stuff" category: two payments and a December budget in it, plus a Food payment. */
async function seed(store: FinanceStore, userId: string) {
  const category = await store.createCategory!({ categoryId: `cat-${userId.slice(0, 8)}`, userId, name: "QA stuff", type: "expense", createdAt: AT },
    { budgetId: `bud-${userId.slice(0, 8)}`, userId, category: "QA stuff", amount: "500.00", currency: "GHS", period: "2026-12", createdAt: AT, updatedAt: AT });
  const add = (n: number, name: string, amount: string, description: string) => store.appendTransaction({
    transactionId: `7a1b2c3d-8888-4888-8888-${userId.slice(-4)}0000000${n}`, createdAt: AT, transactionDate: "2026-12-01", userId, type: "expense",
    amount, currency: "GHS", category: name, description, paymentMethod: "", notes: "", status: "active", updatedAt: AT, sourceUpdateId: `t:${userId}:${n}`,
  });
  await add(1, "QA stuff", "40.00", "QA one");
  await add(2, "QA stuff", "60.00", "QA two");
  await add(3, "Food", "25.00", "Lunch");
  return category;
}

async function journey(store: FinanceStore, userId: string, other: string) {
  const owner = { profileId: userId };
  const category = await seed(store, userId);
  await seed(store, other);

  expect(mergeTargets(category, await store.listCategories!(userId))[0]).toBe("Misc");
  // Someone else's category can't be removed.
  expect(await removeCategoryFor(store, { profileId: other }, { categoryId: category.categoryId }, NOW)).toMatchObject({ ok: false, status: 404 });
  expect(await removeCategoryFor(store, owner, { categoryId: category.categoryId, moveTo: "No such category" }, NOW)).toMatchObject({ ok: false, status: 400 });

  const removed = await removeCategoryFor(store, owner, { categoryId: category.categoryId, moveTo: "food" }, NOW);
  expect(removed).toEqual({ ok: true, name: "QA stuff", movedTo: "Food", moved: 2 });
  expect(await store.listCategories!(userId)).toEqual([]);
  const mine = await store.listTransactions(userId);
  expect(mine.map((row) => row.category).sort()).toEqual(["Food", "Food", "Food"]);
  expect(mine).toHaveLength(3);
  // Food had no December budget, so QA stuff's moves over with the payments.
  expect(await store.listBudgets(userId)).toMatchObject([{ category: "Food", amount: "500.00", period: "2026-12" }]);
  // The other person's category, payments and budget are untouched.
  expect((await store.listCategories!(other)).map((item) => item.name)).toEqual(["QA stuff"]);
  expect((await store.listTransactions(other)).filter((row) => row.category === "QA stuff")).toHaveLength(2);
  expect(await store.listBudgets(other)).toMatchObject([{ category: "QA stuff" }]);
  // Removing it twice is a clean "not yours any more", never an error.
  expect(await removeCategoryFor(store, owner, { categoryId: category.categoryId }, NOW)).toMatchObject({ ok: false, status: 404 });
}

describe("removing one of your own categories", () => {
  it("moves its payments and budget to the one picked, in memory", async () => {
    await journey(new MemoryFinanceStore(), "42", "43");
  });

  it("keeps the other category's budget when both have one for the month", async () => {
    const store = new MemoryFinanceStore();
    const category = await seed(store, "42");
    await store.saveBudget({ budgetId: "food-dec", userId: "42", period: "2026-12", category: "Food", amount: "300.00", currency: "GHS", createdAt: AT, updatedAt: AT });
    await removeCategoryFor(store, { profileId: "42" }, { categoryId: category.categoryId, moveTo: "Food" }, NOW);
    expect(await store.listBudgets("42")).toMatchObject([{ category: "Food", amount: "300.00" }]);
    expect(await store.listBudgets("42")).toHaveLength(1);
  });

  it("with nothing picked, moves payments to Misc", async () => {
    const store = new MemoryFinanceStore();
    const category = await seed(store, "42");
    expect(await removeCategoryFor(store, { profileId: "42" }, { categoryId: category.categoryId }, NOW)).toMatchObject({ ok: true, movedTo: "Misc", moved: 2 });
  });
});

describe("removing a category in Postgres", () => {
  const OWNER = "11111111-1111-4111-8111-111111111111";
  const OTHER = "22222222-2222-4222-8222-222222222222";
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec("create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
    for (const file of readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql") && !/ \d+\.sql$/.test(name)).sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    await db.query("insert into auth.users(id) values($1::uuid),($2::uuid)", [OWNER, OTHER]);
    await db.query("insert into public.profiles(id) values($1::uuid),($2::uuid) on conflict do nothing", [OWNER, OTHER]);
    io.query.mockImplementation(async (_settings: SupabaseSettings, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
  }, 60_000);
  afterAll(async () => { await db.close(); });

  it("does the same in one statement, for the owner only", async () => {
    const { createSupabaseFinanceStore } = await import("@/lib/supabase/finance-store");
    const store = createSupabaseFinanceStore(profile(1).profileId as unknown as SupabaseSettings);
    await journey(store, OWNER, OTHER);
  }, 60_000);
});
