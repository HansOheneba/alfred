import type { Portfolio } from "@/lib/investments/value";
import type { PutInMonth } from "@/lib/investments/put-in-history";

/**
 * Investments are worked out in cedis. People who chose another currency see
 * the totals in theirs: `perGhs` is what one cedi is worth in it today. Each
 * investment's own value keeps its own currency (a dollar account stays in
 * dollars); only the cedi figures move.
 */
export function portfolioIn(portfolio: Portfolio, perGhs: number): Portfolio {
  if (perGhs === 1) return portfolio;
  const at = (value: number) => value * perGhs;
  const maybe = (value: number | null) => (value === null ? null : at(value));
  return {
    ...portfolio,
    totalGhs: at(portfolio.totalGhs),
    investedGhs: maybe(portfolio.investedGhs),
    gainGhs: maybe(portfolio.gainGhs),
    byKind: portfolio.byKind.map((kind) => ({ ...kind, valueGhs: at(kind.valueGhs) })),
    items: portfolio.items.map((item) => ({ ...item, valueGhs: maybe(item.valueGhs), investedGhs: maybe(item.investedGhs), gainGhs: maybe(item.gainGhs) })),
  };
}

export function historyIn(history: PutInMonth[], perGhs: number): PutInMonth[] {
  return perGhs === 1 ? history : history.map((month) => ({ ...month, putInGhs: month.putInGhs * perGhs }));
}

/**
 * What one cedi is worth in `currency` today: from the portfolio's own dollar
 * rate when that's the currency, otherwise from today's rates. Null when it
 * can't be known, and the totals stay in cedis.
 */
export async function perGhsIn(currency: string, usdGhs: number | null, rates: (target: string, sources: string[]) => Promise<Record<string, number> | null>): Promise<number | null> {
  if (currency === "GHS") return 1;
  if (currency === "USD" && usdGhs && usdGhs > 0) return 1 / usdGhs;
  const into = await rates(currency, ["GHS"]);
  return into?.GHS ?? null;
}
