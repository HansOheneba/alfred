import type { LedgerRow, RangePreset } from "@/lib/finance/analytics";
import type { OverviewTransactionFilters } from "./activity-handoff";

export const OVERVIEW_PAGE_SIZE = 15;
/** `categories` and `paid` narrow to any of several categories or payment methods (Activity's filters). */
export type OverviewTransactionQuery = { preset: RangePreset; category: string | null; filters: OverviewTransactionFilters; categories?: string[]; paid?: string[] };
export type OverviewTransactionPick = { categories?: string[]; paid?: string[] };
export type OverviewTransactionPage = { rows: LedgerRow[]; total: number; nextCursor: string | null; version: string; queryKey: string; categories: string[]; methods?: string[] };

export function overviewTransactionQueryKey(query: OverviewTransactionQuery): string {
  const key: unknown[] = [query.preset, query.category, query.filters.search.trim(), query.filters.type, query.filters.category, query.filters.sort];
  if (query.categories?.length || query.paid?.length) key.push(query.categories ?? [], query.paid ?? []);
  return JSON.stringify(key);
}

export function overviewTransactionQueryParams(query: OverviewTransactionQuery): URLSearchParams {
  const params = new URLSearchParams({ range: query.preset, tx_q: query.filters.search, tx_type: query.filters.type, tx_category: query.filters.category, tx_sort: query.filters.sort });
  if (query.category) params.set("category", query.category);
  if (query.categories?.length) params.set("tx_cats", JSON.stringify(query.categories));
  if (query.paid?.length) params.set("tx_paid", JSON.stringify(query.paid));
  return params;
}

/** How a payment method shows when none was recorded; matches the durable display's paymentLabel. */
export const paymentLabel = (row: Pick<LedgerRow, "paymentMethod">) => row.paymentMethod.trim() || "Manual / cash";

export function filterOverviewTransactions(rows: LedgerRow[], filters: OverviewTransactionFilters, pick: OverviewTransactionPick = {}): LedgerRow[] {
  const needle = filters.search.trim().toLowerCase();
  const categories = pick.categories?.length ? new Set(pick.categories) : null, paid = pick.paid?.length ? new Set(pick.paid) : null;
  const list = rows.filter(row =>
    (filters.type === "all" || row.type === filters.type) && (filters.category === "all" || row.category === filters.category)
    && (!categories || categories.has(row.category)) && (!paid || paid.has(paymentLabel(row)))
    && (!needle || row.description.toLowerCase().includes(needle) || row.category.toLowerCase().includes(needle)));
  return [...list].sort((left, right) => {
    if (filters.sort === "amount-desc") return right.minor - left.minor;
    if (filters.sort === "amount-asc") return left.minor - right.minor;
    const byDate = left.date.localeCompare(right.date);
    return filters.sort === "date-asc" ? byDate : -byDate;
  });
}
