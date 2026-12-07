import { PGlite } from "@electric-sql/pglite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ owner: vi.fn(), page: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/lib/web/api", () => ({ requireOwner: mocks.owner }));
vi.mock("@/lib/web/overview", async (original) => ({ ...await original<typeof import("@/lib/web/overview")>(), loadOverviewTransactionPage: mocks.page }));
vi.mock("@/app/components/form-kit", async (original) => ({
  ...await original<typeof import("@/app/components/form-kit")>(),
  Page: (props: { children: ReactNode }) => createElement("div", null, props.children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }), usePathname: () => "/activity", useSearchParams: () => new URLSearchParams() }));

import { ActivityScreen } from "@/app/activity/activity";
import { GET } from "@/app/api/overview/transactions/route";
import { buildAccountingDisplayModel } from "@/lib/finance/accounting/display-builder";
import type { AccountingResult } from "@/lib/finance/accounting/persisted-store";
import { toLedgerRows, type LedgerRow } from "@/lib/finance/analytics";
import type { TransactionRecord } from "@/lib/finance/types";
import { activityHref, overviewTransactionSearch, parseActivityHandoff, parseOverviewTransactionFilters, type OverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { DURABLE_OVERVIEW_PAGE_SQL, durableOverviewOptions } from "@/lib/web/durable-overview";
import { parseOverviewTransactionQuery } from "@/lib/web/overview";
import { filterOverviewTransactions, type OverviewTransactionQuery } from "@/lib/web/overview-transactions";

type Show = OverviewTransactionFilters["type"];
const OWNER = "00000000-0000-4000-8000-000000000077", TODAY = "2026-12-03";
let id = 0;
const record = (type: "expense" | "income", amount: string, category: string, description = category): TransactionRecord => {
  id += 1;
  return {
    rowNumber: id, transactionId: `7a1b2c3d-6666-4666-8666-${String(id).padStart(12, "0")}`, createdAt: `${TODAY}T12:00:${String(id % 60).padStart(2, "0")}.000Z`, transactionDate: TODAY,
    userId: OWNER, type, amount, currency: "GHS", category, description, paymentMethod: "", notes: "", status: "active", updatedAt: `${TODAY}T12:00:00.000Z`, sourceUpdateId: `t:${id}`,
  };
};
// Food 25, Savings 40, Investment 100 and a salary.
const month = [record("expense", "25.00", "Food", "Lunch"), record("expense", "40.00", "Savings"), record("expense", "100.00", "Investment"), record("income", "2000.00", "Salary")];
const EXPECTED: Record<Show, string[]> = { expense: ["Food"], aside: ["Investment", "Savings"], income: ["Salary"], transfer: [], all: ["Food", "Investment", "Salary", "Savings"] };
const SHOWS = Object.keys(EXPECTED) as Show[];
const filters = (type: Show): OverviewTransactionFilters => ({ search: "", type, category: "all", sort: "date-desc" });
const query = (type: Show, categories?: string[]): OverviewTransactionQuery => ({ preset: "all", category: null, filters: filters(type), ...categories ? { categories } : {} });

let db: PGlite;
async function seed(rows: TransactionRecord[]) {
  await db.exec("delete from alfred_display.publications; delete from alfred_display.rows;");
  const result: AccountingResult = { state: { ownerId: OWNER, revision: 0, accounts: [], movements: [], snapshots: [], transfers: [], settlements: [], audit: [] }, rawTransactions: rows, availability: "ready", sourceVersion: "fictional" };
  const model = buildAccountingDisplayModel(result);
  await db.query("insert into alfred_display.publications values($1::uuid,$2::jsonb)", [OWNER, JSON.stringify({ token: "1", epoch: "0", manifest: model.manifest })]);
  await db.query(`insert into alfred_display.rows select $1::uuid,'accounting-display-v1',1,0,value->>'kind',value->>'id',(value->>'ordinal')::integer,value->>'date',value->>'currency',value->>'category',value->>'direction',(value->>'amountMinor')::bigint,(value->>'rankDateAsc')::bigint,(value->>'rankDateDesc')::bigint,(value->>'rankAmountAsc')::bigint,(value->>'rankAmountDesc')::bigint,value->'payload',value->>'status' from jsonb_array_elements($2::jsonb)`, [OWNER, JSON.stringify(model.rows.filter(item => item.kind === "ledger"))]);
}
async function durablePage(input: OverviewTransactionQuery, offset = 0) {
  const result = await db.query<{ bundle: { data: { rows: { category: string }[]; total: number } } }>(DURABLE_OVERVIEW_PAGE_SQL, [OWNER, "accounting-display-v1", "GHS", TODAY, JSON.stringify(durableOverviewOptions(TODAY, input, offset))]);
  return result.rows[0].bundle.data;
}
const sorted = (rows: { category: string }[]) => rows.map(row => row.category).sort();

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create schema alfred_display;create table alfred_display.publications(owner_id uuid primary key,document jsonb);create table alfred_display.rows(owner_id uuid,definition text,token bigint,epoch bigint,kind text,id text,ordinal integer,date text,currency text,category text,direction text,amount_minor bigint,rank_date_asc bigint,rank_date_desc bigint,rank_amount_asc bigint,rank_amount_desc bigint,payload jsonb,status text);create function alfred_display.manifest(owner uuid,definition text)returns jsonb language sql stable as $$select document from alfred_display.publications where owner_id=owner$$;`);
}, 30_000);
afterAll(async () => { await db.close(); });

describe("the Savings & investments filter chip in Activity", () => {
  const rows: LedgerRow[] = toLedgerRows(month);
  const markup = renderToStaticMarkup(createElement(ActivityScreen, { currency: "GHS", today: TODAY, month: { income: 200000, spent: 2500 }, firstPage: { rows, total: rows.length, nextCursor: null, version: "v", queryKey: "k", categories: ["Food", "Investment", "Salary", "Savings"], methods: [] } }));

  it("sits in the Show row with the other chips, styled the same", () => {
    const group = markup.match(/<div class="chips" role="group" aria-label="Show">([\s\S]*?)<\/div>/)?.[1] ?? "";
    const chips = [...group.matchAll(/<button type="button" aria-pressed="(true|false)">([^<]*)<\/button>/g)].map(match => match[2]);
    expect(chips).toEqual(["All", "Spending", "Savings &amp; investments", "Income", "Between your accounts"]);
  });
});

describe("what each filter shows", () => {
  it.each(SHOWS)("%s, in memory", (type) => {
    expect(sorted(filterOverviewTransactions(toLedgerRows(month), filters(type)))).toEqual(EXPECTED[type]);
  });

  it.each(SHOWS)("%s, from the database page, with its count", async (type) => {
    await seed(month);
    const page = await durablePage(query(type));
    expect(sorted(page.rows)).toEqual(EXPECTED[type]);
    expect(page.total).toBe(EXPECTED[type].length);
  });

  it("Spending never lists Savings or Investment, even when they are picked in Filters", async () => {
    await seed(month);
    for (const categories of [["Savings"], ["Savings", "Food"], ["Investment"]]) {
      const expected = categories.filter(category => category === "Food");
      expect(sorted(filterOverviewTransactions(toLedgerRows(month), filters("expense"), { categories }))).toEqual(expected);
      const page = await durablePage(query("expense", categories));
      expect(sorted(page.rows)).toEqual(expected);
      expect(page.total).toBe(expected.length);
    }
  });

  it("Savings & investments narrows by the categories picked in Filters", async () => {
    await seed(month);
    expect(sorted(filterOverviewTransactions(toLedgerRows(month), filters("aside"), { categories: ["Savings", "Food"] }))).toEqual(["Savings"]);
    expect(sorted((await durablePage(query("aside", ["Savings", "Food"]))).rows)).toEqual(["Savings"]);
  });

  it("pages through Savings & investments with the right count, and Spending's count leaves them out", async () => {
    const many = [...Array.from({ length: 18 }, () => record("expense", "5.00", "Savings")), ...Array.from({ length: 4 }, () => record("expense", "9.00", "Food"))];
    await seed(many);
    const first = await durablePage(query("aside")), second = await durablePage(query("aside"), 15);
    expect(first.total).toBe(18);
    expect(first.rows).toHaveLength(15);
    expect(second.rows).toHaveLength(3);
    expect(new Set([...first.rows, ...second.rows].map(row => row.category))).toEqual(new Set(["Savings"]));
    const spending = await durablePage(query("expense"));
    expect(spending.total).toBe(4);
    expect(new Set(spending.rows.map(row => row.category))).toEqual(new Set(["Food"]));
  });
});

describe("the Between your accounts filter", () => {
  const move = { id: "transfer:1", date: TODAY, type: "transfer", minor: 5000, amount: "50.00", currency: "GHS", category: "Transfer", description: "MoMo to Absa", paymentMethod: "" } as unknown as LedgerRow;

  it("in memory, lists only moves between their own accounts", () => {
    expect(filterOverviewTransactions([...toLedgerRows(month), move], filters("transfer")).map(row => row.id)).toEqual(["transfer:1"]);
  });

  it("from the database page, lists only moves between their own accounts", async () => {
    await seed(month);
    await db.query(`insert into alfred_display.rows select owner_id,definition,token,epoch,kind,'transfer:1',99,date,currency,'Transfer','transfer',5000,rank_date_asc,rank_date_desc,rank_amount_asc,rank_amount_desc,jsonb_set(jsonb_set(payload,'{type}','"transfer"'),'{category}','"Transfer"'),status from alfred_display.rows limit 1`);
    const page = await durablePage(query("transfer"));
    expect(page.rows.map(row => row.category)).toEqual(["Transfer"]);
    expect(page.total).toBe(1);
    expect(sorted((await durablePage(query("expense"))).rows)).toEqual(["Food"]);
  });
});

describe("where the type filter is read from the URL", () => {
  it("the payments route accepts tx_type=aside and passes it on", async () => {
    mocks.owner.mockResolvedValue({ profile: { profileId: OWNER }, settings: { supabase: {} } });
    mocks.page.mockResolvedValue({ rows: [], total: 0, nextCursor: null, version: "a".repeat(64), queryKey: "k", categories: [] });
    const response = await GET(new Request("https://fictional.invalid/api/overview/transactions?range=all&tx_q=&tx_type=aside&tx_category=all&tx_sort=date-desc"));
    expect(response.status).toBe(200);
    expect(mocks.page).toHaveBeenCalledWith({ profileId: OWNER }, { supabase: {} }, query("aside"), null);
    expect(parseOverviewTransactionQuery(new URLSearchParams("tx_type=aside")).filters.type).toBe("aside");
  });

  it("links and saved view state keep Savings & investments", () => {
    expect(parseOverviewTransactionFilters("tx_type=aside").type).toBe("aside");
    expect(overviewTransactionSearch("", filters("aside"))).toBe("tx_type=aside");
    expect(parseActivityHandoff(new URL(activityHref({ type: "aside" }), "https://fictional.invalid").search).type).toBe("aside");
  });
});
