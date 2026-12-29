import type { ActivityRow, LedgerRow, RangePreset } from "@/lib/finance/analytics";
import { showsRow, type OverviewTransactionFilters } from "./activity-handoff";

export const OVERVIEW_PAGE_SIZE = 15;
export type OverviewTransactionQuery = { preset: RangePreset; category: string | null; filters: OverviewTransactionFilters; categories?: string[]; paid?: string[]; day?: string };
export type OverviewTransactionPick = Pick<OverviewTransactionQuery, "categories" | "paid" | "day">;
export type OverviewTransactionPage = { rows: ActivityRow[]; total: number; nextCursor: string | null; version: string; queryKey: string; categories: string[]; methods?: string[] };

export function overviewTransactionQueryKey(query: OverviewTransactionQuery): string {
  const key: unknown[] = [query.preset, query.category, query.filters.search.trim(), query.filters.type, query.filters.category, query.filters.sort];
  if (query.categories?.length || query.paid?.length) key.push(query.categories ?? [], query.paid ?? []);
  if (query.day) key.push({ day: query.day });
  return JSON.stringify(key);
}

export function overviewTransactionQueryParams(query: OverviewTransactionQuery): URLSearchParams {
  const params = new URLSearchParams({ range: query.preset, tx_q: query.filters.search, tx_type: query.filters.type, tx_category: query.filters.category, tx_sort: query.filters.sort });
  if (query.category) params.set("category", query.category);
  if (query.categories?.length) params.set("tx_cats", JSON.stringify(query.categories));
  if (query.paid?.length) params.set("tx_paid", JSON.stringify(query.paid));
  if (query.day) params.set("tx_day", query.day);
  return params;
}

export const paymentLabel = (row: Pick<LedgerRow, "paymentMethod">) => row.paymentMethod.trim() || "Manual / cash";

const FILLER = new Set(["on", "at", "for", "in", "to", "the", "a", "an", "of", "and", "with", "spent", "spend", "paid", "pay", "bought", "got"]);

export function searchTerms(search: string): { text: string; minor: number | null }[] {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const kept = words.filter((word) => !FILLER.has(word));
  return (kept.length ? kept : words).map((text) => {
    const number = text.replace(/,/g, "");
    return { text, minor: /^\d+(?:\.\d{1,2})?$/.test(number) ? Math.round(Number(number) * 100) : null };
  });
}

const matchesTerms = (row: ActivityRow, terms: ReturnType<typeof searchTerms>) => {
  const name = row.description.toLowerCase(), category = row.category.toLowerCase();
  return terms.every((term) => name.includes(term.text) || category.includes(term.text) || term.minor === row.minor);
};

export function filterOverviewTransactions<Row extends ActivityRow>(rows: Row[], filters: OverviewTransactionFilters, pick: OverviewTransactionPick = {}): Row[] {
  const terms = searchTerms(filters.search);
  const categories = pick.categories?.length ? new Set(pick.categories) : null, paid = pick.paid?.length ? new Set(pick.paid) : null;
  const list = rows.filter(row =>
    showsRow(filters.type, row) && (filters.category === "all" || row.category === filters.category)
    && (!categories || categories.has(row.category)) && (!paid || row.type !== "transfer" && paid.has(paymentLabel(row)))
    && (!pick.day || row.date === pick.day) && matchesTerms(row, terms));
  const order = new Map(list.map((row, index) => [row, index]));
  return [...list].sort((left, right) => {
    if (filters.sort === "amount-desc") return right.minor - left.minor;
    if (filters.sort === "amount-asc") return left.minor - right.minor;
    const byDate = left.date.localeCompare(right.date);
    return filters.sort === "date-asc" ? byDate : -byDate || order.get(right)! - order.get(left)!;
  });
}
