import { isSpending } from "@/lib/finance/categories";
import { getGettingStartedState } from "@/app/components/getting-started-state";
import {
  RANGE_LABELS, accountTotals, buildSankeyModel, categoryTotals, dailySeries, inRows,
  monthlySeries, presetRange, previousRange, sumMinor, topDescriptions, weekdaySeries,
  weeklyPace, type RangePreset,
} from "@/lib/finance/analytics";
import type { Ledger } from "./ledger";

export function overviewYearRange(today: string) {
  const [year, month] = today.split("-").map(Number);
  return { start: new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10), end: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) };
}

/** All analytics use the complete canonical report; the transaction page never drives totals. */
export function buildOverviewSummary(ledger: Ledger) {
  const { currency, today } = ledger;
  const rows = ledger.rows.filter(row => row.currency === currency);
  const yearRange = overviewYearRange(today);
  const categoryRows = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = categoryRows.get(row.category) ?? [];
    group.push(row); categoryRows.set(row.category, group);
  }
  // A category's own trend is its money out, so Savings still shows what was put aside each month.
  const frames = monthlySeries([], yearRange, currency).slice(-6);
  const categoryTrends = Object.fromEntries([...categoryRows].map(([category, group]) => [category, frames.map(frame => ({ label: frame.label,
    spent: sumMinor(group.filter(row => row.type === "expense" && row.date.startsWith(frame.month))) }))]));
  const monthCategories: MonthCategories = {};
  for (const row of rows) {
    if (!isSpending(row) || row.date < yearRange.start || row.date > yearRange.end) continue;
    const month = row.date.slice(0, 7), list = monthCategories[month] ??= [];
    const item = list.find(entry => entry.category === row.category);
    if (item) item.minor += row.minor; else list.push({ category: row.category, minor: row.minor });
  }
  // Money in and spending each day of the year shown, for the Dashboard's day-by-day bars.
  const byDay = new Map<string, { date: string; spent: number; income: number }>();
  for (const row of rows) {
    if (row.date < yearRange.start || row.date > yearRange.end || (row.type !== "income" && !isSpending(row))) continue;
    const day = byDay.get(row.date) ?? { date: row.date, spent: 0, income: 0 };
    if (row.type === "income") day.income += row.minor; else day.spent += row.minor;
    byDay.set(row.date, day);
  }
  const dayTotals = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  const reports = Object.fromEntries((Object.keys(RANGE_LABELS) as RangePreset[]).map(preset => {
    const range = presetRange(preset, today, rows), previous = previousRange(range);
    const expenses = inRows(rows, range, currency, "spending"), income = inRows(rows, range, currency, "income");
    const categories = categoryTotals(expenses);
    const expenseGroups = new Map<string, typeof expenses>();
    for (const row of expenses) {
      const group = expenseGroups.get(row.category) ?? [];
      group.push(row); expenseGroups.set(row.category, group);
    }
    return [preset, {
      range, previous, spent: sumMinor(expenses), earned: sumMinor(income),
      previousSpent: sumMinor(inRows(rows, previous, currency, "spending")),
      previousEarned: sumMinor(inRows(rows, previous, currency, "income")),
      categories, accounts: accountTotals(expenses), sankey: buildSankeyModel(income, expenses),
      daily: dailySeries(rows, { start: range.start, end: today < range.end && today >= range.start ? today : range.end }, currency),
      weekdays: weekdaySeries(expenses),
      transactionCategories: [...new Set(inRows(rows, range, currency).map(row => row.category))].sort(),
      categoryDetails: Object.fromEntries(categories.map(({ category, minor, count }) => {
        return [category, { minor, count, descriptions: topDescriptions(expenseGroups.get(category) ?? []) }];
      })),
    }];
  })) as Record<RangePreset, OverviewReport>;
  return {
    reports, categoryTrends, monthCategories: sortMonthCategories(monthCategories), dayTotals, pace: weeklyPace(rows, today, currency), monthly: monthlySeries(rows, yearRange, currency),
    totalRowCount: ledger.rows.length, currencyRowCount: rows.length,
    otherCurrencyCount: ledger.rows.length - rows.length, setup: getGettingStartedState(ledger),
  };
}

/** Spending by category for each month of the last year, biggest first. Keyed by "YYYY-MM". */
export type MonthCategories = Record<string, { category: string; minor: number }[]>;

export function sortMonthCategories(months: MonthCategories): MonthCategories {
  for (const list of Object.values(months)) list.sort((a, b) => b.minor - a.minor || a.category.localeCompare(b.category));
  return months;
}

export type OverviewReport = {
  range: ReturnType<typeof presetRange>; previous: ReturnType<typeof previousRange>;
  spent: number; earned: number; previousSpent: number; previousEarned: number;
  categories: ReturnType<typeof categoryTotals>; accounts: ReturnType<typeof accountTotals>;
  sankey: ReturnType<typeof buildSankeyModel>; daily: ReturnType<typeof dailySeries>;
  weekdays: ReturnType<typeof weekdaySeries>; transactionCategories: string[];
  categoryDetails: Record<string, { minor: number; count: number; descriptions: ReturnType<typeof topDescriptions> }>;
};
export type OverviewSummary = ReturnType<typeof buildOverviewSummary>;
