import type { TrackedCard } from "@/lib/finance/budget-offer";
import type { Ledger, LedgerBudget } from "./ledger";
import type { MonthCategories, OverviewSummary } from "./overview-summary";
import type { OverviewTransactionPage } from "./overview-transactions";

/**
 * What the iPhone app's Dashboard, Activity and Budgets show, from the same read as the web pages:
 * the month figures, budgets and the first page of payments. Bank texts, accounting, reports, pins,
 * bills and loans stay on the server. Money is in minor units, except the `amount` strings.
 */
export type AppOverview = {
  /** Today in the person's timezone, "YYYY-MM-DD". */
  today: string;
  currency: string;
  budgets: LedgerBudget[];
  /** Categories they keep an eye on with no limit this month. */
  tracked: TrackedCard[];
  /** Money in, spending and money put aside for each of the last 12 months, oldest first. */
  monthly: { month: string; label: string; spent: number; income: number; aside: number }[];
  /** Spending by category for each month, biggest first, keyed "YYYY-MM". */
  monthCategories: MonthCategories;
  /** Money in and spending on each day with any, oldest first. */
  dayTotals: { date: string; spent: number; income: number }[];
  /** Whether they've logged anything at all. */
  hasPayments: boolean;
  /** The newest payments, every kind and month, as Activity's paging route answers them. */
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
