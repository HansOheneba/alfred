import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/app/components/form-kit", async (original) => ({ ...await original<typeof import("@/app/components/form-kit")>(), Page: (props: { children: ReactNode }) => createElement("div", null, props.children) }));
vi.mock("@/app/components/category-catalog", () => ({ useCategoryLook: () => () => ({ tone: "other", icon: "tag" }), useCustomCategories: () => [], useRefreshCategories: () => () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }), usePathname: () => "/activity", useSearchParams: () => new URLSearchParams() }));

import { ActivityScreen } from "@/app/activity/activity";
import { toLedgerRows } from "@/lib/finance/analytics";
import type { TransactionRecord } from "@/lib/finance/types";
import type { Ledger } from "@/lib/web/ledger";
import { buildOverviewSummary } from "@/lib/web/overview-summary";

const OWNER = "00000000-0000-4000-8000-000000000042", TODAY = "2026-11-20";
const row = (id: number, date: string, amount: string, category: string): TransactionRecord => ({
  rowNumber: id, transactionId: `7a1b2c3d-5555-4555-8555-${String(id).padStart(12, "0")}`, createdAt: `${date}T12:00:00.000Z`, transactionDate: date,
  userId: OWNER, type: "expense", amount, currency: "GHS", category, description: category, paymentMethod: "", notes: "", status: "active", updatedAt: `${date}T12:00:00.000Z`, sourceUpdateId: `t:${id}`,
});
const ledger = (rows: TransactionRecord[]): Ledger => ({ today: TODAY, currency: "GHS", rows: toLedgerRows(rows), budgets: [], goals: [], insights: [], owed: [], owe: [],
  bank: { connected: false, lastUsedAt: null, lastEmptyAt: null, accountNames: [], needsLabel: [], balances: [] } });
const text = (html: string) => html.replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** The web month switch and table as the real page draws them from the real summary. */
function web(records: TransactionRecord[]) {
  const books = ledger(records), summary = buildOverviewSummary(books);
  const month = summary.monthly.find(item => item.month === "2026-11") ?? { income: 0, spent: 0 };
  const markup = renderToStaticMarkup(createElement(ActivityScreen, {
    currency: "GHS", today: TODAY, month: { income: month.income, spent: month.spent },
    months: summary.monthly.map(item => ({ month: item.month, income: item.income, spent: item.spent, aside: item.aside })), where: summary.monthCategories,
    firstPage: { rows: books.rows, total: books.rows.length, nextCursor: null, version: "v", queryKey: "k", categories: [], methods: [] },
  }));
  const previous = markup.match(/<button type="button" aria-label="Previous month"[^>]*>/)?.[0] ?? "(none)";
  return { previous, table: text(markup.match(/<section class="payments".*?<\/section>/)?.[0] ?? "(no table)") };
}

it("Activity on the web can still go back to a month where the only payment was money put aside", () => {
  const control = web([row(1, "2026-10-18", "500.00", "Food")]);
  const saved = web([row(1, "2026-10-18", "500.00", "Savings")]);
  expect(control.previous).not.toContain("disabled");
  expect(saved.previous).not.toContain("disabled");
});
