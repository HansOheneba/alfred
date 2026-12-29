import { canonicalizeAmount } from "@/lib/finance/money";

const SCALE: Record<string, number> = { k: 1_000, m: 1_000_000 };

export function amountsSaid(text: string): Set<string> {
  const said = new Set<string>();
  for (const match of text.matchAll(/(?<![-\u2212\d.,])(\d[\d,]*(?:\.\d+)?)\s*([km])?(?![\p{L}\d])/giu)) {
    const value = Number(match[1].replace(/,/g, "")) * (match[2] ? SCALE[match[2].toLowerCase()] : 1);
    const amount = Number.isFinite(value) ? canonicalizeAmount(Number(value.toFixed(2))) : null;
    if (amount) said.add(amount);
  }
  return said;
}

const WORD_SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12 };
const MONEY_MOVED = /\b(?:receiv\w*|got|earn\w*|paid|pay|spen[dt]\w*|bought|buy|sold|sell|sent|send|income|salary|came in|log|save|record|add|transfer\w*|deposit\w*|withdr[ae]w\w*|cost|lent|borrow\w*|budget\w*|limit)\b/i;

export function amountOverLimit(text: string, maxMinor: number): number | null {
  if (!MONEY_MOVED.test(text)) return null;
  let largest: number | null = null;
  for (const match of text.matchAll(/(?<![-−+\d.,])([1-9][\d,]*(?:\.\d+)?)\s*(k|mn?|million|bn?|billion|tn?|trillion|thousand)?(?![\p{L}\d])/giu)) {
    const value = Number(match[1].replace(/,/g, "")) * (match[2] ? WORD_SCALE[match[2].toLowerCase()] : 1);
    if (Number.isFinite(value) && Math.round(value * 100) > maxMinor && (largest === null || value > largest)) largest = value;
  }
  return largest;
}
