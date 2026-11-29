import type { Contribution } from "./store";

export type PutInMonth = { month: string; putInGhs: number };

const shift = (month: string, by: number) => {
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};

/**
 * What they had put in by the end of each of the last few months, in cedis, and
 * the net amount put in this month. Money from before Alfred (in the total but
 * with no dated contribution) counts from the start, so the last month matches
 * "You put in". Contributions in a currency with no cedi rate are left out.
 */
export function putInHistory(contributions: readonly Contribution[], options: { today: string; investedGhs: number | null; usdGhs: number | null; months?: number }): { months: PutInMonth[]; thisMonthGhs: number } {
  const count = options.months ?? 6;
  const thisMonth = options.today.slice(0, 7);
  const first = shift(thisMonth, -(count - 1));
  const ghs = (item: Contribution) => {
    const amount = Number(item.amount);
    if (!Number.isFinite(amount)) return 0;
    if (item.currency === "GHS") return amount;
    if (item.currency === "USD" && options.usdGhs) return amount * options.usdGhs;
    return 0;
  };
  const dated = contributions.filter((item) => item.occurredOn.slice(0, 10) <= options.today);
  const total = dated.reduce((sum, item) => sum + ghs(item), 0);
  const before = Math.max(0, (options.investedGhs ?? total) - total);
  const months = Array.from({ length: count }, (_, index) => {
    const month = shift(first, index);
    const by = dated.filter((item) => item.occurredOn.slice(0, 7) <= month).reduce((sum, item) => sum + ghs(item), 0);
    return { month, putInGhs: Math.max(0, Math.round((before + by) * 100) / 100) };
  });
  const thisMonthGhs = Math.round(dated.filter((item) => item.occurredOn.startsWith(thisMonth)).reduce((sum, item) => sum + ghs(item), 0) * 100) / 100;
  return { months, thisMonthGhs };
}
