import type { InterpretedAction } from "@/lib/finance/schemas";
import { formatMinor, toMinor } from "@/lib/finance/money";

/** Words people use for a currency instead of its code. */
const WORDS: [RegExp, string][] = [
  [/\bcedis?\b|GH₵|₵/i, "GHS"],
  [/\b(?:us\s*)?dollars?\b|\bbucks\b|US\$/i, "USD"],
  [/\beuros?\b|€/i, "EUR"],
  [/\bpounds?\b|\bquid\b|£/i, "GBP"],
  [/\bnairas?\b|₦/i, "NGN"],
  [/\bshillings?\b/i, "KES"],
  [/\brands?\b/i, "ZAR"],
  [/\brupees?\b|₹/i, "INR"],
  [/\byen\b|¥/i, "JPY"],
  [/\bfrancs?\b/i, "XOF"],
];

let known: Set<string> | null = null;
function isCurrencyCode(code: string): boolean {
  known ??= new Set(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : ["GHS", "USD", "EUR", "GBP", "NGN", "KES", "ZAR", "INR", "JPY", "XOF", "CAD", "AUD"]);
  return known.has(code);
}

/** The currencies someone named in their own words: codes like USD, symbols, or words like cedis. */
export function statedCurrencies(texts: string[]): Set<string> {
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(/(?<![A-Za-z])([A-Za-z]{3})(?![A-Za-z])/g)) {
      const code = match[1].toUpperCase();
      // Lower-case three-letter words ("the", "for") are words, not codes.
      if (match[1] === code && isCurrencyCode(code)) found.add(code);
      else if (/^(?:usd|ghs|eur|gbp|ngn|kes|zar|cad|aud|inr)$/i.test(code)) found.add(code);
    }
    for (const [pattern, code] of WORDS) if (pattern.test(text)) found.add(code);
    // A bare $ is the person's dollar, which the model reads from their default; it says nothing new here.
  }
  return found;
}

/** How long a currency named in an earlier message still counts: a quick follow-up, not something said hours ago. */
const CARRY_MS = 15 * 60_000;

/**
 * Their own words that decide the currency: this message, plus the last couple
 * they sent just before it. "50 cedis for lunch", then "and 20 for transport",
 * is still cedis; "Received 9.3k" two hours after mentioning cedis is not.
 */
export function wordsForCurrency(text: string, history: { role: string; body: string; createdAt: string }[], now: Date): string[] {
  const recent = history
    .filter((item) => item.role === "user")
    .slice(-2)
    .filter((item) => now.getTime() - Date.parse(item.createdAt) <= CARRY_MS);
  return [text, ...recent.map((item) => item.body)];
}

/** Investments keep their own currency: a dollar account is in USD whatever the person's currency is. */
const OWN_CURRENCY = new Set(["add_investment", "update_investment", "invest_money"]);

/**
 * Money the person didn't name a currency for is in their own currency. The
 * model sometimes picks one from its examples or earlier messages instead (say
 * cedis after they switched to dollars); this puts it back, and fixes the
 * amount in a question Alfred asks about it.
 */
export function keepToStatedCurrency(action: InterpretedAction, texts: string[], own: string): InterpretedAction {
  const stated = statedCurrencies(texts);
  // Once they named a currency, what the model made of it is checked further on, not quietly changed here.
  if (stated.size) return action;
  const changed: { amount: string; from: string }[] = [];
  const fix = (value: unknown, skip: boolean): unknown => {
    if (Array.isArray(value)) return value.map((item) => fix(item, skip));
    if (!value || typeof value !== "object") return value;
    const record = value as Record<string, unknown>;
    const inside = skip || (typeof record.type === "string" && OWN_CURRENCY.has(record.type));
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(record)) next[key] = key === "question" ? item : fix(item, inside);
    const currency = record.currency;
    if (!inside && typeof currency === "string" && currency !== own && !stated.has(currency)) {
      next.currency = own;
      const amount = [record.amount, record.target_amount].find((item): item is string => typeof item === "string");
      if (amount) changed.push({ amount, from: currency });
    }
    return next;
  };
  const fixed = fix(action, false) as InterpretedAction;
  if (fixed.type === "clarify" && changed.length) {
    let question = fixed.question;
    for (const { amount, from } of changed) {
      let minor: number;
      try { minor = toMinor(amount); } catch { continue; }
      question = question.split(formatMinor(minor, from)).join(formatMinor(minor, own));
    }
    return { ...fixed, question };
  }
  return fixed;
}
