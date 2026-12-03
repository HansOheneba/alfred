import type { LedgerRow, RangePreset } from "@/lib/finance/analytics";
import { isSpending } from "@/lib/finance/categories";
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

/** Little words people type around a payment ("50 on bolt") that no name needs to contain. */
const FILLER = new Set(["on", "at", "for", "in", "to", "the", "a", "an", "of", "and", "with", "spent", "spend", "paid", "pay", "bought", "got"]);

/**
 * Search text as words that must all match. A word matches a payment's name or category; a number also
 * matches its amount, so "50 on bolt" finds a Bolt payment of 50. Words that are only filler are dropped
 * unless nothing else is left.
 */
export function searchTerms(search: string): { text: string; minor: number | null }[] {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const kept = words.filter((word) => !FILLER.has(word));
  return (kept.length ? kept : words).map((text) => {
    const number = text.replace(/,/g, "");
    return { text, minor: /^\d+(?:\.\d{1,2})?$/.test(number) ? Math.round(Number(number) * 100) : null };
  });
}

const matchesTerms = (row: LedgerRow, terms: ReturnType<typeof searchTerms>) => {
  const name = row.description.toLowerCase(), category = row.category.toLowerCase();
  return terms.every((term) => name.includes(term.text) || category.includes(term.text) || term.minor === row.minor);
};

export function filterOverviewTransactions(rows: LedgerRow[], filters: OverviewTransactionFilters, pick: OverviewTransactionPick = {}): LedgerRow[] {
  const terms = searchTerms(filters.search);
  const categories = pick.categories?.length ? new Set(pick.categories) : null, paid = pick.paid?.length ? new Set(pick.paid) : null;
  const list = rows.filter(row =>
    (filters.type === "all" || (filters.type === "expense" && filters.category === "all" && !categories ? isSpending(row) : row.type === filters.type)) && (filters.category === "all" || row.category === filters.category)
    && (!categories || categories.has(row.category)) && (!paid || paid.has(paymentLabel(row)))
    && matchesTerms(row, terms));
  // Newest first also means the latest-recorded payment of a day comes first; the list arrives oldest-recorded first.
  const order = new Map(list.map((row, index) => [row, index]));
  return [...list].sort((left, right) => {
    if (filters.sort === "amount-desc") return right.minor - left.minor;
    if (filters.sort === "amount-asc") return left.minor - right.minor;
    const byDate = left.date.localeCompare(right.date);
    return filters.sort === "date-asc" ? byDate : -byDate || order.get(right)! - order.get(left)!;
  });
}
