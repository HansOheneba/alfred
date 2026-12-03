import type { InlineButton } from "@/lib/telegram/client";
import { normalizeCategory } from "@/lib/finance/categories";
import type { CategoryRecord, PendingActionRecord, TransactionRecord } from "@/lib/finance/types";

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
 * for that word alone. Beside a clear word ("lunch at the bar", "chocolate bar") they ask nothing.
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
  return null;
}

const FILLER = new Set(["a", "an", "the", "some", "at", "to", "from", "in", "on", "for", "my"]);

/**
 * The vague word a payment's name is and nothing more ("Bar", "the bar"), unless they have a category
 * of that name. Given what they wrote, it must be their own word (🍺 isn't), and for a single payment
 * nothing else they wrote may name a category ("20 at the bar, put it under Food").
 */
export function vagueWord(description: string, custom: readonly CategoryRecord[] = [], said?: string, single = true): AskedMerchant | null {
  const words = (description.toLowerCase().match(/\p{L}+/gu) ?? []).filter((word) => !FILLER.has(word));
  const key = words.length === 1 && words[0] in VAGUE_WORDS ? words[0] : null;
  if (!key || custom.some((category) => category.type === "expense" && category.name.toLowerCase() === key)) return null;
  const theirs: string[] | null = said === undefined ? null : said.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (theirs && (!theirs.includes(key) || single && theirs.some((word) => !(word in VAGUE_WORDS) && normalizeCategory(word, "expense", custom)))) return null;
  return { key, name: key.charAt(0).toUpperCase() + key.slice(1), likely: VAGUE_WORDS[key] };
}

/**
 * The category they filed a merchant under last time, so the question is asked only once. For a vague
 * word only their answer counts: the payment a card asked about, saved from that card.
 */
export function rememberedCategory(merchant: AskedMerchant, rows: TransactionRecord[], pending: PendingActionRecord[] = []): string | null {
  if (merchant.key in VAGUE_WORDS) {
    const answered = new Set(pending.filter((action) => action.status === "completed" && action.actionType === "create_transaction").flatMap((action) => {
      const payload = (() => { try { return JSON.parse(action.payloadJson) as { originUpdateId?: string; asked?: number }; } catch { return null; } })();
      return typeof payload?.asked === "number" ? [`update:${payload.originUpdateId}:${payload.asked}`] : [];
    }));
    const latest = rows
      .filter((row) => row.status === "active" && answered.has(row.sourceUpdateId) && vagueWord(row.description)?.key === merchant.key)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    return latest?.category ?? null;
  }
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

/** True when a message is Alfred asking which category a merchant goes under, on its first line. */
export function asksMerchant(body: string): boolean {
  const match = /^(.+) → (.+)\?$/.exec(body.trim().split("\n")[0]);
  return Boolean(match && (askedMerchant(match[1]) || vagueWord(match[1])));
}
