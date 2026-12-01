/** Money as people write it: "50 zł", "$12.50", "GH₵3,000". Whole amounts drop the ".00". */
export function spokenMoney(amount: string, currency: string): string {
  const value = Number(amount.replace(/,/g, ""));
  const digits = Number.isInteger(value) ? 0 : 2;
  const number = value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  let symbol = currency;
  try {
    symbol = new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((part) => part.type === "currency")?.value ?? currency;
  } catch {
    // An unknown code still reads fine as "XYZ 50".
  }
  if (symbol === currency) return `${currency} ${number}`;
  // Letter symbols like "zł" or "kr" follow the number; marks like "$" and "GH₵" lead it.
  return /\p{Ll}/u.test(symbol) && /^[\p{L}.]+$/u.test(symbol) ? `${number} ${symbol}` : `${symbol}${number}`;
}
