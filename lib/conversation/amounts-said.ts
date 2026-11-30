import { canonicalizeAmount } from "@/lib/finance/money";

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
