import { readdirSync, readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { budgetCategory } from "@/lib/finance/budget-save";
import { categoryList, countsAsSpending, normalizeCategory } from "@/lib/finance/categories";
import { financeActionSchema, lookupQuerySchema } from "@/lib/finance/schemas";

describe("investments are a category", () => {
  it("has Investment beside Savings, with the words people use for it", () => {
    expect(categoryList("expense")).toContain("Investment");
    expect(categoryList("expense")).toContain("Savings");
    for (const word of ["investment", "invested", "t-bill", "treasury bills", "shares", "mutual fund", "pension"]) expect(normalizeCategory(word, "expense"), word).toBe("Investment");
    expect(normalizeCategory("savings", "expense")).toBe("Savings");
  });

  it("is money out that isn't spending, like savings: neither gets a budget", () => {
    expect(countsAsSpending("Investment")).toBe(false);
    expect(countsAsSpending("Savings")).toBe(false);
    expect(budgetCategory("Investment", [])).toEqual({ ok: false, message: "Investment isn't spending, so it doesn't get a budget. Pick a spending category." });
    expect(budgetCategory("Savings", [])).toEqual({ ok: false, message: "Savings isn't spending, so it doesn't get a budget. Pick a spending category." });
  });

  it("has no investment actions or lookup left for the model to pick", () => {
    for (const type of ["get_investments", "add_investment", "update_investment", "invest_money"]) expect(financeActionSchema.safeParse({ type, name: "T-bill", amount: "500.00", currency: "GHS", direction: "in", kind: "tbill" }).success, type).toBe(false);
    expect(lookupQuerySchema.safeParse({ tool: "investments" }).success).toBe(false);
    expect(financeActionSchema.safeParse({ type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "500.00", currency: "GHS", category: "Investment", description: "T-bill", date: null, payment_method: null, notes: null }] }).success).toBe(true);
  });
});

describe("what people already recorded as investments", () => {
  const OWNER = "33333333-3333-4333-8333-333333333333";
  const FILE = "supabase/migrations/20261202090000_investments_to_category.sql";
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec("create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
    for (const file of readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql") && !/ \d+\.sql$/.test(name)).sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    await db.query("insert into auth.users(id) values($1::uuid)", [OWNER]);
    await db.query("insert into public.profiles(id) values($1::uuid) on conflict do nothing", [OWNER]);
    await db.exec(`
      insert into public.investments (id, owner_id, name, kind, currency, invested_before, principal, started_on) values
        ('aaaaaaaa-0000-4000-8000-000000000001', '${OWNER}', 'Risevest', 'us_stocks', 'USD', 0, null, null),
        ('aaaaaaaa-0000-4000-8000-000000000002', '${OWNER}', '91-day T-bill', 'tbill', 'GHS', 0, 5000, '2026-10-01'),
        ('aaaaaaaa-0000-4000-8000-000000000003', '${OWNER}', 'Databank fund', 'mutual_fund', 'GHS', 2000, null, null),
        ('aaaaaaaa-0000-4000-8000-000000000004', '${OWNER}', 'Value only', 'other', 'GHS', 0, null, null);
      insert into public.investment_contributions (id, investment_id, owner_id, amount, currency, occurred_on, note) values
        ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '${OWNER}', 1130, 'GHS', '2026-10-25', 'To Risevest Technologies'),
        ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', '${OWNER}', -1500, 'GHS', '2026-11-05', '');
    `);
  }, 60_000);
  afterAll(async () => { await db.close(); });

  it("become Investment payments, once, and stay where they were too", async () => {
    await db.exec(readFileSync(FILE, "utf8"));
    await db.exec(readFileSync(FILE, "utf8"));
    const rows = (await db.query<{ type: string; amount: string; currency: string; category: string; description: string; day: string; status: string }>(
      "select type, amount::text, currency, category, description, transaction_date::text as day, status from public.transactions where owner_id=$1::uuid order by transaction_date, description", [OWNER])).rows;
    expect(rows).toEqual([
      { type: "expense", amount: "5000.00", currency: "GHS", category: "Investment", description: "91-day T-bill", day: "2026-10-01", status: "active" },
      { type: "expense", amount: "1130.00", currency: "GHS", category: "Investment", description: "Risevest", day: "2026-10-25", status: "active" },
      { type: "income", amount: "1500.00", currency: "GHS", category: "Other", description: "From Risevest", day: "2026-11-05", status: "active" },
      expect.objectContaining({ type: "expense", amount: "2000.00", category: "Investment", description: "Databank fund" }),
    ]);
    expect((await db.query<{ count: string }>("select count(*)::text as count from public.investments")).rows[0].count).toBe("4");
    expect((await db.query<{ count: string }>("select count(*)::text as count from public.investment_contributions")).rows[0].count).toBe("2");
  }, 60_000);
});
