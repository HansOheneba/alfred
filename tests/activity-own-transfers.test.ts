import { PGlite } from "@electric-sql/pglite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }), usePathname: () => "/activity", useSearchParams: () => new URLSearchParams() }));

import { ActivityScreen } from "@/app/activity/activity";
import type { BankMessage } from "@/lib/bank/store";
import type { UserProfile } from "@/lib/config";
import { buildAccountingDisplayModel } from "@/lib/finance/accounting/display-builder";
import type { AccountingResult } from "@/lib/finance/accounting/persisted-store";
import { sourceMovements } from "@/lib/finance/accounting/sources";
import { emptyAccountingState } from "@/lib/finance/accounting/types";
import { projectAccountingTransactions } from "@/lib/finance/accounting/view";
import { toLedgerRows, type ActivityRow } from "@/lib/finance/analytics";
import type { TransactionRecord } from "@/lib/finance/types";
import type { DurableBundle } from "@/lib/finance/accounting/durable-read";
import { DURABLE_OVERVIEW_SQL, durableOverviewOptions, overviewSummaryFromFacts, type DurableOverviewFacts } from "@/lib/web/durable-overview";
import type { ActivityShow } from "@/lib/web/activity-handoff";
import type { Ledger } from "@/lib/web/ledger";
import { overviewTransactionPage } from "@/lib/web/overview";
import { buildOverviewSummary } from "@/lib/web/overview-summary";
import type { OverviewTransactionQuery } from "@/lib/web/overview-transactions";

const OWNER = "00000000-0000-4000-8000-000000000091", TODAY = "2026-12-04";
const profile = { profileId: OWNER, currency: "GHS", timezone: "Africa/Accra" } as UserProfile;
const query = (type: ActivityShow = "all", extra: Partial<OverviewTransactionQuery> = {}): OverviewTransactionQuery => ({ preset: "this_month", category: null, filters: { search: "", type, category: "all", sort: "date-desc" }, ...extra });

const record = (id: string, type: "income" | "expense", amount: string, category: string, description: string, sourceUpdateId = `chat:${id}`): TransactionRecord => ({
  rowNumber: 0, transactionId: `7a1b2c3d-9999-4999-8999-${id.padStart(12, "0")}`, createdAt: `${TODAY}T09:00:00.000Z`, transactionDate: TODAY, userId: OWNER, type, amount, currency: "GHS",
  category, description, paymentMethod: "MoMo", notes: "", status: "active", updatedAt: `${TODAY}T09:00:00.000Z`, sourceUpdateId,
});
const text = (id: string, patch: Partial<BankMessage>): BankMessage => ({
  id, ownerId: OWNER, source: "momo", channel: "shortcut", externalId: null, direction: "out", kind: "transfer_own", amount: "500.00", fee: "0.00", currency: "GHS",
  counterparty: "", balance: null, occurredAt: `${TODAY}T10:00:00.000Z`, status: "transfer", transactionId: null, feeTransactionId: null, askedAt: null, raw: "fictional text", readBy: "rules", ...patch,
});

const everyday = [record("1", "expense", "40.00", "Food", "Lunch"), record("2", "income", "3000.00", "Salary", "Pay"), record("3", "expense", "200.00", "Savings", "Put aside")];
const fee = record("4", "expense", "5.00", "Fees", "MoMo fee", "bank:out-1:fee");
const sent = text("out-1", { source: "momo", direction: "out", fee: "5.00", counterparty: "ABSA BANK", feeTransactionId: fee.transactionId });
const arrived = text("in-1", { source: "absa", direction: "in", counterparty: "", occurredAt: `${TODAY}T10:02:00.000Z` });

function accounting(raw: TransactionRecord[], messages: BankMessage[]): AccountingResult {
  return { state: { ...emptyAccountingState(OWNER), movements: sourceMovements(OWNER, raw, messages) }, availability: "ready", sourceVersion: "fictional", rawTransactions: raw, bankMessages: messages };
}
function ledgerOf(result: AccountingResult): Ledger {
  const rows = toLedgerRows(projectAccountingTransactions(result.rawTransactions, result.state));
  return { today: TODAY, currency: "GHS", rows, budgets: [], goals: [], insights: [], owed: [], owe: [], bank: { connected: false, lastUsedAt: null, lastEmptyAt: null, accountNames: [], needsLabel: [], balances: [] } };
}
const page = (result: AccountingResult, input = query()) => overviewTransactionPage(profile, result, ledgerOf(result).rows, TODAY, input);
const transfers = (rows: ActivityRow[]) => rows.filter((row) => row.type === "transfer");

const withTransfer = accounting([...everyday, fee], [sent, arrived]);
const feeOnly = accounting([...everyday, fee], []);
const nothing = accounting(everyday, []);

describe("a transfer between the person's own accounts in Activity", () => {
  it("shows once, from the account it left to the one it reached, for what arrived, beside its fee", () => {
    const rows = page(withTransfer).rows;
    expect(transfers(rows)).toEqual([expect.objectContaining({ type: "transfer", description: "MoMo to Absa", from: "MoMo", to: "Absa", minor: 50000, amount: "500.00", currency: "GHS", date: TODAY })]);
    expect(rows.filter((row) => row.category === "Fees").map((row) => [row.type, row.minor])).toEqual([["expense", 500]]);
    expect(page(withTransfer).total).toBe(page(feeOnly).total + 1);
  });

  it("changes no total: Activity, Home and day totals match the month without it, less only its fee", () => {
    expect(buildOverviewSummary(ledgerOf(withTransfer))).toEqual(buildOverviewSummary(ledgerOf(feeOnly)));
    const zeroFee = accounting(everyday, [{ ...sent, fee: "0.00", feeTransactionId: null }, arrived]);
    expect(buildOverviewSummary(ledgerOf(zeroFee))).toEqual(buildOverviewSummary(ledgerOf(nothing)));
    const spent = (result: AccountingResult) => buildOverviewSummary(ledgerOf(result)).reports.this_month.spent;
    expect(spent(withTransfer) - spent(nothing)).toBe(500);
  });

  it("shows only under All, never under Spending, Savings & investments or Income, or a category or account pick", () => {
    expect(transfers(page(withTransfer, query("all")).rows)).toHaveLength(1);
    for (const type of ["expense", "aside", "income"] as const) expect(transfers(page(withTransfer, query(type)).rows)).toEqual([]);
    expect(transfers(page(withTransfer, query("all", { categories: ["Food"] })).rows)).toEqual([]);
    expect(transfers(page(withTransfer, query("all", { paid: ["MoMo", "Manual / cash"] })).rows)).toEqual([]);
    expect(page(withTransfer).categories).toEqual(page(feeOnly).categories);
    expect(page(withTransfer).methods).toEqual(page(feeOnly).methods);
  });

  it("is found by searching for either account", () => {
    expect(transfers(page(withTransfer, { ...query(), filters: { ...query().filters, search: "absa" } }).rows)).toHaveLength(1);
  });

  it("shows a side whose other side never came alone, and never two rows for one transfer", () => {
    expect(transfers(page(accounting([...everyday, fee], [sent])).rows).map((row) => row.description)).toEqual(["MoMo to another account"]);
    expect(transfers(page(accounting(everyday, [arrived])).rows).map((row) => row.description)).toEqual(["Another account to Absa"]);
    const paidOut = text("in-3", { direction: "in", amount: "1.00", raw: "Payment received for GHS 1.00 from Credit.Inv Current Balance: GHS 170.12 . Available Balance: GHS 170.12. Reference: PowerApp Balance withdrawal to FICTIONAL PERSON ****1110. Transaction ID: 52100000091." });
    expect(transfers(page(accounting(everyday, [paidOut])).rows).map((row) => row.description)).toEqual(["PowerApp to MoMo"]);
    const again = [text("out-2", { occurredAt: `${TODAY}T15:00:00.000Z` }), text("in-2", { source: "absa", direction: "in", occurredAt: `${TODAY}T15:01:00.000Z` })];
    expect(transfers(page(accounting([...everyday, fee], [sent, arrived, ...again])).rows)).toHaveLength(2);
  });

  it("is not listed once the person counts either side as a payment instead", () => {
    const result = accounting([...everyday, fee], [sent, arrived]);
    result.state.movements = result.state.movements.map((movement) => movement.id === "bank:in-1" ? { ...movement, status: "confirmed" } : movement);
    expect(transfers(page(result).rows).map((row) => row.description)).toEqual(["MoMo to another account"]);
  });
});

const at = (time: string) => `${TODAY}T${time}:00.000Z`;
const logged = (id: string, type: "income" | "expense", description: string, time: string) => ({ ...record(id, type, "20.00", type === "income" ? "Salary" : "Food", description, `bank:msg-${id}`), createdAt: at("23:00"), occurred: at(time) });
const paid = [logged("11", "expense", "Breakfast", "08:10"), logged("12", "income", "Morning pay", "09:30"), logged("13", "expense", "Dinner", "19:45"), logged("14", "income", "Evening pay", "20:15")];
const typed = { ...record("15", "expense", "9.00", "Food", "Typed at noon"), createdAt: at("12:00") };
const mixedDay = accounting([...paid, typed], [sent, arrived, ...paid.map((item) => text(`msg-${item.transactionId.slice(-2)}`, { kind: "payment", status: "recorded", direction: item.type === "income" ? "in" : "out", amount: item.amount, transactionId: item.transactionId, occurredAt: item.occurred }))]);
const newestFirst = ["Evening pay", "Dinner", "Typed at noon", "MoMo to Absa", "Morning pay", "Breakfast"];
const names = (rows: ActivityRow[]) => rows.map((row) => row.description);

describe("the order within a day", () => {
  it("follows the time on the texts, with income, spending and transfers mixed together", () => {
    expect(names(page(mixedDay).rows)).toEqual(newestFirst);
    expect(names(page(mixedDay, { ...query(), filters: { ...query().filters, sort: "date-asc" } }).rows)).toEqual([...newestFirst].reverse());
  });

  it("sends the time a transfer left", () => {
    expect(transfers(page(mixedDay).rows)).toEqual([expect.objectContaining({ occurredAt: sent.occurredAt })]);
  });
});

describe("the same transfer from the stored display", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create schema alfred_display;create table alfred_display.publications(owner_id uuid primary key,document jsonb);create table alfred_display.rows(owner_id uuid,definition text,token bigint,epoch bigint,kind text,id text,ordinal integer,date text,currency text,category text,direction text,amount_minor bigint,rank_date_asc bigint,rank_date_desc bigint,rank_amount_asc bigint,rank_amount_desc bigint,payload jsonb);create function alfred_display.manifest(owner uuid,definition text)returns jsonb language sql stable as $$select document from alfred_display.publications where owner_id=owner$$;`);
  }, 30_000);
  afterAll(async () => { await db.close(); });
  async function read(result: AccountingResult, input = query()) {
    const model = buildAccountingDisplayModel(result);
    await db.exec("delete from alfred_display.publications; delete from alfred_display.rows;");
    await db.query("insert into alfred_display.publications values($1::uuid,$2::jsonb)", [OWNER, JSON.stringify({ token: "1", epoch: "0", manifest: model.manifest })]);
    await db.query(`insert into alfred_display.rows select $1::uuid,'accounting-display-v1',1,0,value->>'kind',value->>'id',(value->>'ordinal')::integer,value->>'date',value->>'currency',value->>'category',value->>'direction',(value->>'amountMinor')::bigint,(value->>'rankDateAsc')::bigint,(value->>'rankDateDesc')::bigint,(value->>'rankAmountAsc')::bigint,(value->>'rankAmountDesc')::bigint,value->'payload' from jsonb_array_elements($2::jsonb)`, [OWNER, JSON.stringify(model.rows.filter((row) => row.kind === "ledger"))]);
    return (await db.query<{ bundle: DurableBundle<DurableOverviewFacts> }>(DURABLE_OVERVIEW_SQL, [OWNER, "accounting-display-v1", "GHS", TODAY, JSON.stringify(durableOverviewOptions(TODAY, input))])).rows[0].bundle;
  }

  it("lists the same rows as the live read and keeps every total the same", async () => {
    const bundle = await read(withTransfer);
    expect(bundle.data.page.rows).toEqual(page(withTransfer).rows);
    const setup = buildOverviewSummary(ledgerOf(withTransfer)).setup;
    expect(overviewSummaryFromFacts(bundle, TODAY, "GHS", setup)).toEqual(buildOverviewSummary(ledgerOf(feeOnly)));
    expect(bundle.manifest.ledger.count).toBe(ledgerOf(withTransfer).rows.length);
  });

  it("keeps the same order within a day", async () => {
    expect((await read(mixedDay)).data.page.rows).toEqual(page(mixedDay).rows);
  });

  it("shows it only under All", async () => {
    expect(transfers((await read(withTransfer, query("all"))).data.page.rows)).toHaveLength(1);
    for (const type of ["expense", "aside", "income"] as const) expect(transfers((await read(withTransfer, query(type))).data.page.rows)).toEqual([]);
    expect(transfers((await read(withTransfer, query("all", { paid: ["Manual / cash", "MoMo"] }))).data.page.rows)).toEqual([]);
  });
});

describe("how Activity draws it", () => {
  const first = page(withTransfer);
  const markup = renderToStaticMarkup(createElement(ActivityScreen, { currency: "GHS", today: TODAY, month: { income: 300000, spent: 4500 }, firstPage: first }));
  const row = markup.match(/<button type="button" class="row">(?:(?!<\/button>)[\s\S])*MoMo to Absa[\s\S]*?<\/button>/)?.[0] ?? "";

  it("titles it by both accounts, says what it is, and shows what arrived with no sign, in grey", () => {
    expect(row).toContain("<b>MoMo to Absa</b>");
    expect(row).toContain("<small>Between accounts transfer</small>");
    expect(row).toMatch(/<span class="amt moved">GHS 500\.00<\/span>/);
    expect(row).not.toMatch(/[+−]/);
  });

  it("leaves the day's total as it was without the transfer", () => {
    const without = renderToStaticMarkup(createElement(ActivityScreen, { currency: "GHS", today: TODAY, month: { income: 300000, spent: 4500 }, firstPage: page(feeOnly) }));
    const total = (html: string) => html.match(/<span class="net">([^<]*)<\/span>/)?.[1];
    expect(total(markup)).toBeDefined();
    expect(total(markup)).toBe(total(without));
  });
});
