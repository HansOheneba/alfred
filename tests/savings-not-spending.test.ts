import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createLookup } from "@/lib/conversation/lookups";
import { buildAccountingDisplayModel } from "@/lib/finance/accounting/display-builder";
import type { DurableBundle } from "@/lib/finance/accounting/durable-read";
import type { AccountingResult } from "@/lib/finance/accounting/persisted-store";
import { projectAccountingTransactions } from "@/lib/finance/accounting/view";
import { dayNet, toLedgerRows } from "@/lib/finance/analytics";
import { drawChart } from "@/lib/finance/charts";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { TransactionRecord } from "@/lib/finance/types";
import { buildChatContext } from "@/lib/web/chat-context";
import { DURABLE_OVERVIEW_SQL, durableOverviewOptions, overviewSummaryFromFacts, type DurableOverviewFacts } from "@/lib/web/durable-overview";
import type { Ledger } from "@/lib/web/ledger";
import { buildOverviewSummary } from "@/lib/web/overview-summary";
import { profile } from "./helpers";

const OWNER = "00000000-0000-4000-8000-000000000042", owner = { ...profile(42), profileId: OWNER }, TODAY = "2026-11-20";
const row = (id: number, date: string, amount: string, category: string): TransactionRecord => ({
  rowNumber: id, transactionId: `7a1b2c3d-5555-4555-8555-${String(id).padStart(12, "0")}`, createdAt: `${date}T12:00:00.000Z`, transactionDate: date,
  userId: OWNER, type: "expense", amount, currency: "GHS", category, description: category, paymentMethod: "", notes: "", status: "active",
  updatedAt: `${date}T12:00:00.000Z`, sourceUpdateId: `t:${id}`,
});
const records = [
  row(1, "2026-11-18", "10.00", "Food"), row(2, "2026-11-18", "500.00", "Savings"), row(3, "2026-11-18", "200.00", "Investment"),
  row(4, "2026-10-18", "10.00", "Food"), row(5, "2026-10-18", "500.00", "Savings"), row(6, "2026-10-18", "200.00", "Investment"),
  row(7, "2026-11-11", "10.00", "Food"), row(8, "2026-11-11", "500.00", "Savings"), row(9, "2026-11-11", "200.00", "Investment"),
];
const TEN = 1000, thisMonth = records.filter(item => item.transactionDate.startsWith("2026-11-18"));
const ledger = (rows: TransactionRecord[]): Ledger => ({ today: TODAY, currency: "GHS", rows: toLedgerRows(rows), budgets: [], goals: [], insights: [], owed: [], owe: [],
  bank: { connected: false, lastUsedAt: null, lastEmptyAt: null, accountNames: [], needsLabel: [], balances: [] } });

describe("Savings and Investment are money out, not spending", () => {
  it("chat side panel and stats panel: Spent, Left, top categories and the chart count only Food", () => {
    const { month } = buildChatContext(ledger(thisMonth));
    expect(month.spentMinor).toBe(TEN);
    expect(month.incomeMinor - month.spentMinor).toBe(-TEN);
    expect(month.categories.map(item => item.category)).toEqual(["Food"]);
    expect(month.days.at(-1)?.cumulative).toBe(TEN);
    expect(month.count).toBe(3);
  });

  it("Home and Activity from the in-memory books: Spent, Compared with, Money out and Where it went", () => {
    const summary = buildOverviewSummary(ledger(records));
    expect(summary.monthly.find(item => item.month === "2026-11")?.spent).toBe(2 * TEN);
    expect(summary.monthly.find(item => item.month === "2026-10")?.spent).toBe(TEN);
    expect(summary.monthCategories["2026-11"]).toEqual([{ category: "Food", minor: 2 * TEN }]);
    const report = summary.reports.this_month;
    expect([report.spent, report.categories.map(item => item.category), report.daily.at(-1)?.cumulative]).toEqual([2 * TEN, ["Food"], 2 * TEN]);
    expect(summary.pace.thisWeekMinor).toBe(TEN);
    expect(summary.pace.lastWeekSameStretchMinor).toBe(TEN);
  });

  it("Activity's day Total leaves money put aside out", () => {
    expect(dayNet(toLedgerRows(thisMonth))).toBe(-TEN);
  });

  it("\"what did I spend\": the lookup's total is the spending alone", async () => {
    const store = new MemoryFinanceStore();
    for (const item of thisMonth) await store.appendTransaction(item);
    const [result] = await createLookup({ store }, owner)([{ tool: "transactions", text: "spent", from: "2026-11-01", to: "2026-11-30" }]);
    expect(result.lines).toEqual(expect.arrayContaining(["Total expense: GH₵10.00", "Total set aside: GH₵700.00"]));
    expect(result.lines.join("\n")).not.toMatch(/Total expense: GH₵710/);
  });

  it("\"what did I spend\" as a chart: by category and over time", () => {
    for (const by of ["category", "day"] as const) {
      const drawn = drawChart({ query: { measure: "spending", by, period: "this_month" }, transactions: thisMonth, userId: OWNER, currency: "GHS", today: TODAY });
      if (!drawn.ok) throw new Error(drawn.message);
      expect(drawn.chart.totalMinor).toBe(TEN);
    }
  });

  it("a chart of Savings itself still shows the money put aside", () => {
    const drawn = drawChart({ query: { measure: "spending", by: "category", period: "this_month", category: "Savings" }, transactions: thisMonth, userId: OWNER, currency: "GHS", today: TODAY });
    if (!drawn.ok) throw new Error(drawn.message);
    expect(drawn.chart.totalMinor).toBe(50_000);
  });
});

describe("the same rule in the database read that Home and Activity use", () => {
  let db: PGlite;
  const result: AccountingResult = { state: { ownerId: OWNER, revision: 0, accounts: [], movements: [], snapshots: [], transfers: [], settlements: [], audit: [] }, rawTransactions: records, availability: "ready", sourceVersion: "fictional" };
  beforeAll(async () => {
    const model = buildAccountingDisplayModel(result);
    db = new PGlite();
    await db.exec(`create schema alfred_display;create table alfred_display.publications(owner_id uuid primary key,document jsonb);create table alfred_display.rows(owner_id uuid,definition text,token bigint,epoch bigint,kind text,id text,ordinal integer,date text,currency text,category text,direction text,amount_minor bigint,rank_date_asc bigint,rank_date_desc bigint,rank_amount_asc bigint,rank_amount_desc bigint,payload jsonb);create function alfred_display.manifest(owner uuid,definition text)returns jsonb language sql stable as $$select document from alfred_display.publications where owner_id=owner$$;`);
    await db.query("insert into alfred_display.publications values($1::uuid,$2::jsonb)", [OWNER, JSON.stringify({ token: "1", epoch: "0", manifest: model.manifest })]);
    await db.query(`insert into alfred_display.rows select $1::uuid,'accounting-display-v1',1,0,value->>'kind',value->>'id',(value->>'ordinal')::integer,value->>'date',value->>'currency',value->>'category',value->>'direction',(value->>'amountMinor')::bigint,(value->>'rankDateAsc')::bigint,(value->>'rankDateDesc')::bigint,(value->>'rankAmountAsc')::bigint,(value->>'rankAmountDesc')::bigint,value->'payload' from jsonb_array_elements($2::jsonb)`, [OWNER, JSON.stringify(model.rows.filter(item => item.kind === "ledger"))]);
  }, 30_000);
  afterAll(async () => { await db.close(); });

  it("matches the in-memory books: Food alone is spent", async () => {
    const query = { preset: "this_month" as const, category: null, filters: { search: "", type: "all" as const, category: "all", sort: "date-desc" as const } };
    const bundle = (await db.query<{ bundle: DurableBundle<DurableOverviewFacts> }>(DURABLE_OVERVIEW_SQL, [OWNER, "accounting-display-v1", "GHS", TODAY, JSON.stringify(durableOverviewOptions(TODAY, query))])).rows[0].bundle;
    const books = ledger(projectAccountingTransactions(records, result.state));
    const summary = overviewSummaryFromFacts(bundle, TODAY, "GHS", buildOverviewSummary(books).setup);
    expect(summary.monthly.find(item => item.month === "2026-11")?.spent).toBe(2 * TEN);
    expect(summary.reports.this_month.spent).toBe(2 * TEN);
    expect(summary.reports.this_month.previousSpent).toBe(TEN);
    expect(summary.pace.thisWeekMinor).toBe(TEN);
    expect(summary).toEqual(buildOverviewSummary(books));
    expect(summary.monthAside["2026-11"]).toEqual([{ category: "Savings", minor: 100_000 }, { category: "Investment", minor: 40_000 }]);
    expect(summary.dayTotals.find(item => item.date === "2026-11-18")).toEqual({ date: "2026-11-18", spent: TEN, income: 0, aside: 70_000 });
  });
});
