import { canonicalizeAmount } from "@/lib/finance/money";
import { LIMITS } from "@/lib/config";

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
 * one the person typed. Anything Alfred worked out itself (a total, a split, a
 * guess) gets a Yes/No card first.
 */
export function everyAmountSaid(amounts: string[], text: string): boolean {
  const said = amountsSaid(text);
  return amounts.length > 0 && amounts.every((amount) => {
    const canonical = canonicalizeAmount(amount);
    return canonical !== null && said.has(canonical);
  });
}

const WORD_SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3, grand: 1e3, m: 1e6, mn: 1e6, mil: 1e6, mill: 1e6, million: 1e6,
  b: 1e9, bn: 1e9, bil: 1e9, billion: 1e9, tn: 1e12, trillion: 1e12,
};

/**
 * True when the text has an amount bigger than one entry can hold ("5 billion",
 * "99999999999", "1e12", "GH₵5,000,000,000.00"). Long figures starting with 0
 * are phone or account numbers, not money.
 */
export function aboveLimit(text: string): boolean {
  const most = LIMITS.maxMinor / 100;
  for (const match of text.matchAll(/(?<![\d.,])(\d[\d,]*(?:\.\d+)?(?:e\d{1,3})?)\s*(k|thousand|grand|m|mn|mil|mill|millions?|b|bn|bil|billions?|tn|trillions?)?(?![\p{L}\d])/giu)) {
    const digits = match[1].replace(/,/g, "");
    if (/^0\d{8,}$/.test(digits)) continue;
    const scale = match[2] ? WORD_SCALE[match[2].toLowerCase().replace(/s$/, "")] ?? 1 : 1;
    if (Number(digits) * scale > most) return true;
  }
  return false;
}
