import { canonicalizeAmount } from "@/lib/finance/money";
import { amountsInWords } from "@/lib/finance/word-amounts";

const SCALE: Record<string, number> = { k: 1_000, m: 1_000_000 };

/** Every amount written in a message, as canonical strings, reading shorthand like 1.2k as 1200.00. A negative one doesn't count. */
export function amountsSaid(text: string): Set<string> {
  const said = new Set<string>();
  for (const match of text.matchAll(/(?<![-\u2212\d.,])(\d[\d,]*(?:\.\d+)?)\s*([km])?(?![\p{L}\d])/giu)) {
    const value = Number(match[1].replace(/,/g, "")) * (match[2] ? SCALE[match[2].toLowerCase()] : 1);
    const amount = Number.isFinite(value) ? canonicalizeAmount(Number(value.toFixed(2))) : null;
    if (amount) said.add(amount);
  }
  return said;
}

/**
 * One rule for when chat saves a payment without asking: every amount in it is
 * one the person typed in digits. Anything Alfred worked out itself (a total, a
 * split, a guess) or read from words ("tea twenty") gets a Yes/No card first,
 * even when the same number also appears in digits ("QA r16 bun sixteen").
 */
export function everyAmountSaid(amounts: string[], text: string): boolean {
  const said = amountsSaid(text);
  const inWords = new Set(amountsInWords(text).map((value) => canonicalizeAmount(value)));
  return amounts.length > 0 && amounts.every((amount) => {
    const canonical = canonicalizeAmount(amount);
    return canonical !== null && said.has(canonical) && !inWords.has(canonical);
  });
}

const WORD_SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12 };
/** Words that say money moved or should be written down, so a big number is an amount rather than a phone number or a year. */
const MONEY_MOVED = /\b(?:receiv\w*|got|earn\w*|paid|pay|spen[dt]\w*|bought|buy|sold|sell|sent|send|income|salary|came in|log|save|record|add|transfer\w*|deposit\w*|withdr[ae]w\w*|cost|lent|borrow\w*|budget\w*|limit)\b/i;

/**
 * The largest amount a message names when it's more than one payment can hold
 * (LIMITS.maxMinor), or null. "5 billion", "5bn" and "5,000,000,000" all count; a
 * number starting with 0 or + is a phone number, not money.
 */
export function amountOverLimit(text: string, maxMinor: number): number | null {
  if (!MONEY_MOVED.test(text)) return null;
  let largest: number | null = null;
  for (const match of text.matchAll(/(?<![-−+\d.,])([1-9][\d,]*(?:\.\d+)?)\s*(k|mn?|million|bn?|billion|tn?|trillion|thousand)?(?![\p{L}\d])/giu)) {
    const value = Number(match[1].replace(/,/g, "")) * (match[2] ? WORD_SCALE[match[2].toLowerCase()] : 1);
    if (Number.isFinite(value) && Math.round(value * 100) > maxMinor && (largest === null || value > largest)) largest = value;
  }
  return largest;
}
