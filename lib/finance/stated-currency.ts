import type { InterpretedAction } from "@/lib/finance/schemas";
import { formatMinor, toMinor } from "@/lib/finance/money";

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

export function statedCurrencies(texts: string[]): Set<string> {
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(/(?<![A-Za-z])([A-Za-z]{3})(?![A-Za-z])/g)) {
      const code = match[1].toUpperCase();
      if (match[1] === code && isCurrencyCode(code)) found.add(code);
      else if (/^(?:usd|ghs|eur|gbp|ngn|kes|zar|cad|aud|inr)$/i.test(code)) found.add(code);
    }
    for (const [pattern, code] of WORDS) if (pattern.test(text)) found.add(code);
  }
  return found;
}

const CARRY_MS = 15 * 60_000;

export function wordsForCurrency(text: string, history: { role: string; body: string; createdAt: string }[], now: Date): string[] {
  const recent = history
    .filter((item) => item.role === "user")
    .slice(-2)
    .filter((item) => now.getTime() - Date.parse(item.createdAt) <= CARRY_MS);
  return [text, ...recent.map((item) => item.body)];
}


const usesDollarSign = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(0).includes("$");

export function keepToStatedCurrency(action: InterpretedAction, texts: string[], own: string): InterpretedAction {
  const stated = statedCurrencies(texts);
  if (stated.size || texts.some((text) => /(?<![A-Za-z])\$/.test(text)) && !usesDollarSign(own)) return action;
  const changed: { amount: string; from: string }[] = [];
  const fix = (value: unknown, skip: boolean): unknown => {
    if (Array.isArray(value)) return value.map((item) => fix(item, skip));
    if (!value || typeof value !== "object") return value;
    const record = value as Record<string, unknown>;
    const inside = skip;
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
