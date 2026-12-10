import type { TrackedCard } from "@/lib/finance/budget-offer";
import type { Ledger, LedgerBudget } from "./ledger";
import type { MonthCategories, OverviewSummary } from "./overview-summary";
import type { OverviewTransactionPage } from "./overview-transactions";

export type AppOverview = {
  today: string;
  currency: string;
  budgets: LedgerBudget[];
  tracked: TrackedCard[];
  monthly: { month: string; label: string; spent: number; income: number; aside: number }[];
  monthCategories: MonthCategories;
  dayTotals: { date: string; spent: number; income: number }[];
  hasPayments: boolean;
  firstPage: OverviewTransactionPage;
};

type OverviewRead = {
  ledger: Pick<Ledger, "today" | "currency" | "budgets" | "tracked">;
  summary: Pick<OverviewSummary, "monthly" | "monthCategories" | "dayTotals" | "totalRowCount">;
  firstPage: OverviewTransactionPage;
};

export function appOverview({ ledger, summary, firstPage }: OverviewRead): AppOverview {
  return {
    today: ledger.today,
    currency: ledger.currency,
    budgets: ledger.budgets,
    tracked: ledger.tracked ?? [],
    monthly: summary.monthly,
    monthCategories: summary.monthCategories,
    dayTotals: summary.dayTotals,
    hasPayments: summary.totalRowCount > 0,
    firstPage,
  };
}
