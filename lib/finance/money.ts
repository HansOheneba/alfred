import { LIMITS } from "@/lib/config";
import { capMinor, capText, overCap } from "@/lib/finance/amount-cap";

const POSITIVE_AMOUNT = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;

export function toMinor(amount: string): number {
  const negative = amount.startsWith("-");
  const unsigned = negative ? amount.slice(1) : amount;
  const [whole, fraction = ""] = unsigned.split(".");
  if (!/^(?:0|[1-9]\d*)$/.test(whole) || fraction.length > 2) {
    throw new Error("Invalid amount.");
  }
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return negative ? -minor : minor;
}

export function canonicalizeAmount(
  value: unknown,
  options?: { allowZero?: boolean },
): string | null {
  const allowZero = options?.allowZero ?? false;
  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    if (Object.is(value, -0)) return null;
    const raw = value.toString();
    if (/e/i.test(raw)) return null;
    text = raw;
  } else if (typeof value === "string") {
    text = value.trim().replace(/,/g, "").replace(/\s+/g, "");
    text = text.replace(/^(?:GH₵|GHS|₵)/i, "");
  } else {
    return null;
  }

  if (!POSITIVE_AMOUNT.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const canonical = `${whole}.${fraction.padEnd(2, "0")}`;
  const minor = toMinor(canonical);
  if (minor > LIMITS.maxMinor) return null;
  if (minor < 0) return null;
  if (minor === 0 && !allowZero) return null;
  return canonical;
}

export function formatMinor(minor: number, currency: string): string {
  const negative = minor < 0;
  const absolute = Math.abs(minor);
  const amount = `${negative ? "-" : ""}${Math.trunc(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount));
}

export function formatAmount(amount: string, currency: string): string {
  return formatMinor(toMinor(amount), currency);
}

/** The largest amount the database holds, written out: "999,999,999,999.99". */
export const MAX_AMOUNT_TEXT = (LIMITS.maxMinor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * What to tell someone whose amount can't be saved: the limit when it's too big, otherwise how to write one.
 * With a currency, the limit is that currency's own (see amount-cap), written "GHS 1,000,000,000.00" like the app's other amounts.
 */
export function amountProblem(value: unknown, currency?: string | null, budget = false): string {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.replace(/[,\s]/g, "") : "";
  const most = currency ? `${currency.toUpperCase()} ${capText(currency)}` : capText(currency);
  if (/^\d+(?:\.\d{1,2})?$/.test(text) && overCap(text, currency)) return `That's more than Alfred can ${budget ? "set as a budget" : "save"}: the most is ${most}.`;
  return "Enter a positive amount with up to two decimals.";
}

/** Said in chat when an amount is over the currency's limit: nothing is saved, and the limit is named. */
export function overLimitReply(currency: string, budget = false): string {
  const most = formatMinor(capMinor(currency), currency);
  return budget
    ? `That's more than I can set as a budget: the most is ${most}. No budget was set. If you meant a smaller amount, send it again.`
    : `That's more than I can save as one payment: the most is ${most}. Nothing was saved. If you meant a smaller amount, send it again.`;
}
