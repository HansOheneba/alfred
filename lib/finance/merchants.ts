import type { InlineButton } from "@/lib/telegram/client";
import { normalizeCategory } from "@/lib/finance/categories";
import type { TransactionRecord } from "@/lib/finance/types";

/**
 * Merchants that sell more than one kind of thing, so a payment to them could go under more than one
 * category: Bolt is rides and food delivery. Alfred asks once which it was, with the likely category
 * first, and files that merchant the same way from then on. Never made into a category of their own.
 */
const ASK_MERCHANTS: Record<string, { name: string; likely: string }> = {
  bolt: { name: "Bolt", likely: "Transport" },
};

/**
 * Words that say a payment happened but not what it was for ("bar 20", "stuff 50"). When one is the
 * only clue, Alfred asks once the same way, with a likely category first, and remembers the answer
 * for that word. Beside a clear word ("lunch at the bar") they ask nothing. The one list of them.
 */
const VAGUE_WORDS: Record<string, string> = {
  bar: "Social", drinks: "Social", party: "Social", outing: "Social", hangout: "Social", event: "Social",
  shop: "Personal", shopping: "Personal", store: "Personal", stuff: "Personal", things: "Personal",
};

export type AskedMerchant = { key: string; name: string; likely: string };

/** The merchant a payment's name mentions that Alfred asks about, if any. */
export function askedMerchant(...names: (string | null | undefined)[]): AskedMerchant | null {
  for (const name of names) {
    for (const word of (name ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
      const merchant = ASK_MERCHANTS[word];
      if (merchant) return { key: word, ...merchant };
    }
  }
  // Only the payment's own name counts here: the category beside it is a guess, not a clue they gave.
  const words = (names[0] ?? "").toLowerCase().match(/[\p{L}]+/gu) ?? [];
  const vague = words.find((word) => word in VAGUE_WORDS);
  if (!vague || words.some((word) => !(word in VAGUE_WORDS) && normalizeCategory(word, "expense"))) return null;
  return { key: vague, name: vague.charAt(0).toUpperCase() + vague.slice(1), likely: VAGUE_WORDS[vague] };
}

/** The category they filed this merchant under last time, so the question is asked only once. */
export function rememberedCategory(merchant: AskedMerchant, rows: TransactionRecord[]): string | null {
  const mentions = (row: TransactionRecord) => askedMerchant(row.description)?.key === merchant.key;
  const latest = rows
    .filter((row) => row.status === "active" && row.type === "expense" && row.category !== "Misc" && mentions(row))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  return latest?.category ?? null;
}

/** A merchant answer button: "m:<card>:<category>", or "*" for the list of categories. */
const CHOICE = /^m:([A-Za-z0-9_-]{1,80}):(.{1,40})$/;

export const ANOTHER_CATEGORY = "*";

export function merchantChoice(actionId: string, category: string): string {
  return `m:${actionId}:${category}`;
}

export function parseMerchantChoice(choice: string): { actionId: string; category: string } | null {
  const match = CHOICE.exec(choice);
  return match ? { actionId: match[1], category: match[2] } : null;
}

/** "Bolt → Transport?": the card's question, whose Confirm saves it under the likely category. */
export function merchantQuestion(merchant: AskedMerchant): string {
  return `${merchant.name} → ${merchant.likely}?`;
}

/** The tap beside that card for any other category. */
export function anotherCategoryButtons(actionId: string): InlineButton[][] {
  return [[{ text: "Another category", callbackData: merchantChoice(actionId, ANOTHER_CATEGORY) }]];
}

/** True when a message is Alfred asking which category a merchant goes under. */
export function asksMerchant(body: string): boolean {
  const match = /^(.+) → (.+)\?$/.exec(body.trim());
  return Boolean(match && askedMerchant(match[1]));
}
