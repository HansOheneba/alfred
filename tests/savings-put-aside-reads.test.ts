import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildAccountingDisplayModel } from "@/lib/finance/accounting/display-builder";
import type { AccountingResult } from "@/lib/finance/accounting/persisted-store";
import { toLedgerRows } from "@/lib/finance/analytics";
import type { TransactionRecord } from "@/lib/finance/types";
import { buildDisplayInsightFacts, formatDisplayInsights } from "@/lib/finance/display-insight-facts";
import { buildChatContext } from "@/lib/web/chat-context";
import type { Ledger } from "@/lib/web/ledger";
import { filterOverviewTransactions } from "@/lib/web/overview-transactions";
import { DURABLE_OVERVIEW_PAGE_SQL, durableOverviewOptions } from "@/lib/web/durable-overview";
import { profile } from "./helpers";

const OWNER = "00000000-0000-4000-8000-000000000042", owner = { ...profile(42), profileId: OWNER, currency: "GHS" };
const row = (id: number, date: string, amount: string, category: string): TransactionRecord => ({
  rowNumber: id, transactionId: `7a1b2c3d-5555-4555-8555-${String(id).padStart(12, "0")}`, createdAt: `${date}T12:00:00.000Z`, transactionDate: date,
  userId: OWNER, type: "expense", amount, currency: "GHS", category, description: category, paymentMethod: "", notes: "", status: "active",
  updatedAt: `${date}T12:00:00.000Z`, sourceUpdateId: `t:${id}`,
});
const TODAY = new Date().toISOString().slice(0, 10);
// Someone whose only payments this month are money put aside.
const records = [row(1, TODAY, "500.00", "Savings"), row(2, TODAY, "200.00", "Investment"), row(3, TODAY, "10.00", "Food")];
const putAsideOnly = records.slice(0, 2);

let db: PGlite;
async function seed(rows: TransactionRecord[]) {
  await db.exec("delete from alfred_display.publications; delete from alfred_display.rows;");
  const result: AccountingResult = { state: { ownerId: OWNER, revision: 0, accounts: [], movements: [], snapshots: [], transfers: [], settlements: [], audit: [] }, rawTransactions: rows, availability: "ready", sourceVersion: "fictional" };
  const model = buildAccountingDisplayModel(result);
  await db.query("insert into alfred_display.publications values($1::uuid,$2::jsonb)", [OWNER, JSON.stringify({ token: "1", epoch: "0", manifest: model.manifest })]);
  await db.query(`insert into alfred_display.rows select $1::uuid,'accounting-display-v1',1,0,value->>'kind',value->>'id',(value->>'ordinal')::integer,value->>'date',value->>'currency',value->>'category',value->>'direction',(value->>'amountMinor')::bigint,(value->>'rankDateAsc')::bigint,(value->>'rankDateDesc')::bigint,(value->>'rankAmountAsc')::bigint,(value->>'rankAmountDesc')::bigint,value->'payload',value->>'status' from jsonb_array_elements($2::jsonb)`, [OWNER, JSON.stringify(model.rows.filter(item => item.kind === "ledger"))]);
}

vi.mock("@/lib/finance/accounting/durable-read", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/finance/accounting/durable-read")>();
  return {
    ...real,
    durableDisplayEnabled: () => true,
    tryReadDurableBundle: async (_settings: unknown, ownerId: string, sql: string, values: unknown[] = []) =>
      (await db.query<{ bundle: unknown }>(sql, [ownerId, "accounting-display-v1", ...values])).rows[0].bundle,
  };
});
vi.mock("@/lib/web/durable-planning", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/web/durable-planning")>();
  return { ...real, loadDurablePlanning: async () => ({ budgets: [], goals: [], loans: [], bills: [], held: [], metadata: { connected: false, lastUsedAt: null, lastEmptyAt: null, accountNames: [], balances: [] } }) };
});

const ledger = (rows: TransactionRecord[]): Ledger => ({ today: TODAY, currency: "GHS", rows: toLedgerRows(rows), budgets: [], goals: [], insights: [], owed: [], owe: [],
  bank: { connected: false, lastUsedAt: null, lastEmptyAt: null, accountNames: [], needsLabel: [], balances: [] } });

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create schema alfred_display;create table alfred_display.publications(owner_id uuid primary key,document jsonb);create table alfred_display.rows(owner_id uuid,definition text,token bigint,epoch bigint,kind text,id text,ordinal integer,date text,currency text,category text,direction text,amount_minor bigint,rank_date_asc bigint,rank_date_desc bigint,rank_amount_asc bigint,rank_amount_desc bigint,payload jsonb,status text);create function alfred_display.manifest(owner uuid,definition text)returns jsonb language sql stable as $$select document from alfred_display.publications where owner_id=owner$$;`);
}, 30_000);
afterAll(async () => { await db.close(); });

// Places the first pass missed: money put aside is money out, never spending.
describe("money put aside on the reads the first pass missed", () => {
  it("a month with only money put aside still shows on the chat panel, on both reads", async () => {
    const { loadChatContext } = await import("@/lib/web/secondary-read-models");
    await seed(putAsideOnly);
    const durable = await loadChatContext(owner, { supabase: {} } as never);
    const memory = buildChatContext(ledger(putAsideOnly));
    expect(durable.month.count).toBe(memory.month.count);
  });

  it("Activity 'Spending' filter (tx_type=expense), in-memory", () => {
    const rows = filterOverviewTransactions(toLedgerRows(records), { search: "", type: "expense", category: "all", sort: "date-desc" });
    expect(rows.map(item => item.category)).toEqual(["Food"]);
    // Savings lives under Savings & investments, even when it is the category picked.
    expect(filterOverviewTransactions(toLedgerRows(records), { search: "", type: "expense", category: "Savings", sort: "date-desc" })).toEqual([]);
    expect(filterOverviewTransactions(toLedgerRows(records), { search: "", type: "aside", category: "Savings", sort: "date-desc" }).map(item => item.category)).toEqual(["Savings"]);
  });

  it("Activity 'Spending' filter (tx_type=expense), durable page SQL", async () => {
    await seed(records);
    const query = { preset: "all" as const, category: null, filters: { search: "", type: "expense" as const, category: "all", sort: "date-desc" as const } };
    const bundle = (await db.query<{ bundle: { data: { rows: { category: string }[]; total: number } } }>(DURABLE_OVERVIEW_PAGE_SQL, [OWNER, "accounting-display-v1", "GHS", TODAY, JSON.stringify(durableOverviewOptions(TODAY, query))])).rows[0].bundle;
    expect(bundle.data.rows.map(item => item.category)).toEqual(["Food"]);
  });

  it("Activity 'Savings & investments' with Savings picked in the filter sheet lists it, the same on both reads", async () => {
    await seed(records);
    for (const categories of [["Savings"], ["Savings", "Food"]]) {
      const memory = filterOverviewTransactions(toLedgerRows(records), { search: "", type: "aside", category: "all", sort: "amount-desc" }, { categories });
      const query = { preset: "all" as const, category: null, filters: { search: "", type: "aside" as const, category: "all", sort: "amount-desc" as const }, categories };
      const bundle = (await db.query<{ bundle: { data: { rows: { category: string }[]; total: number } } }>(DURABLE_OVERVIEW_PAGE_SQL, [OWNER, "accounting-display-v1", "GHS", TODAY, JSON.stringify(durableOverviewOptions(TODAY, query))])).rows[0].bundle;
      expect(memory.map(item => item.category)).toEqual(["Savings"]);
      expect(bundle.data.rows.map(item => item.category)).toEqual(["Savings"]);
      expect(bundle.data.total).toBe(memory.length);
    }
  });
});

describe("chat answers about spending", () => {
  it("\"Last 5 spends\" leaves money put aside out", async () => {
    const { basicQuestion } = await import("@/lib/finance/basic-questions");
    const { handleAction } = await import("@/lib/finance/action-router");
    const { MemoryFinanceStore } = await import("@/lib/finance/memory-store");
    const store = new MemoryFinanceStore();
    const base = profile(42);
    for (const item of [row(11, "2026-10-28", "10.00", "Food"), row(12, "2026-10-28", "500.00", "Savings"), row(13, "2026-10-28", "200.00", "Investment")]) await store.appendTransaction({ ...item, userId: base.profileId });
    const action = basicQuestion("Last 5 spends")!;
    const reply = await handleAction(action as never, { profile: base, store, now: new Date("2026-10-29T10:00:00.000Z"), updateId: 1, chatId: 1, confirmTransactions: "auto", pendingTtlMs: 60_000, createId: () => "3f2a1c4e-1111-4111-8111-111111111399", createActionId: () => "a1" } as never);
    expect(reply.text).not.toMatch(/Savings|Investment/);
  });

  it("insights say what was invested, apart from what was spent", () => {
    const facts = buildDisplayInsightFacts({ userId: OWNER, currency: "GHS", range: { start: TODAY.slice(0, 8) + "01", end: TODAY }, today: TODAY, transactions: records });
    const lines = formatDisplayInsights(facts, []);
    expect(lines).toContain("Total spent: GH₵10.00 across 1 expenses.");
    expect(lines).toContain("Put into savings: GH₵500.00.");
    expect(lines).toContain("Invested: GH₵200.00.");
  });
});
