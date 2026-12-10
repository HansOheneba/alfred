export function spokenMoney(amount: string, currency: string): string {
  const value = Number(amount.replace(/,/g, ""));
  const digits = Number.isInteger(value) ? 0 : 2;
  const number = value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  let symbol = currency;
  try {
    symbol = new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((part) => part.type === "currency")?.value ?? currency;
  } catch {
  }
  if (symbol === currency) return `${currency} ${number}`;
  return /\p{Ll}/u.test(symbol) && /^[\p{L}.]+$/u.test(symbol) ? `${number} ${symbol}` : `${symbol}${number}`;
}
