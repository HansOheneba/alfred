import type { InvestmentView } from "@/lib/investments/value";

/** "91-day · Government of Ghana", "GSE · 4,100 shares": the kind, then where it's held, leaving out what the name already says. */
export function describe(item: InvestmentView): string {
  const { investment } = item;
  const name = investment.name.toLowerCase();
  const shares = item.holdings.reduce((sum, holding) => sum + holding.quantity, 0);
  return [
    name.includes(item.kindLabel.toLowerCase()) ? "" : item.kindLabel,
    investment.provider && !name.includes(investment.provider.toLowerCase()) ? investment.provider : "",
    item.holdings.length === 1 ? `${shares.toLocaleString("en-US")} ${shares === 1 ? "share" : "shares"}` : item.holdings.length > 1 ? `${item.holdings.length} holdings` : "",
    investment.currency !== "GHS" ? `in ${investment.currency}` : "",
  ].filter(Boolean).join(" · ");
}
