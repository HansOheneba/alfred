import type { TrackedCard } from "@/lib/finance/budget-offer";
import type { Ledger, LedgerBudget } from "./ledger";
import { sortMonthCategories, type MonthCategories, type OverviewSummary } from "./overview-summary";
import type { OverviewTransactionPage } from "./overview-transactions";

export type AppOverview = {
  today: string;
  currency: string;
  budgets: LedgerBudget[];
  tracked: TrackedCard[];
  monthly: { month: string; label: string; spent: number; income: number }[];
  monthCategories: MonthCategories;
  dayTotals: { date: string; spent: number; income: number }[];
  hasPayments: boolean;
  firstPage: OverviewTransactionPage;
};

type OverviewRead = {
  ledger: Pick<Ledger, "today" | "currency" | "budgets" | "tracked">;
  summary: Pick<OverviewSummary, "monthly" | "monthCategories" | "monthAside" | "dayTotals" | "totalRowCount">;
  firstPage: OverviewTransactionPage;
};

const wentOut = <Row extends { spent: number; aside: number }>({ aside, ...row }: Row) => ({ ...row, spent: row.spent + aside });

function everyCategory({ monthCategories, monthAside }: OverviewRead["summary"]): MonthCategories {
  const months = new Set([...Object.keys(monthCategories), ...Object.keys(monthAside)]);
  return sortMonthCategories(Object.fromEntries([...months].map((month) => [month, [...(monthCategories[month] ?? []), ...(monthAside[month] ?? [])]])));
}

export function appOverview({ ledger, summary, firstPage }: OverviewRead): AppOverview {
  return {
    today: ledger.today,
    currency: ledger.currency,
    budgets: ledger.budgets,
    tracked: ledger.tracked ?? [],
    monthly: summary.monthly.map(wentOut),
    monthCategories: everyCategory(summary),
    dayTotals: summary.dayTotals.map(wentOut),
    hasPayments: summary.totalRowCount > 0,
    firstPage,
  };
}
