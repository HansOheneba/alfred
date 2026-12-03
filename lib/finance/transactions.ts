import type { UserProfile } from "@/lib/config";
import { categoryInWords, categoryPhrase, normalizeCategory, readCategories, validateCategoryName } from "@/lib/finance/categories";
import { isSaneTransactionDate } from "@/lib/finance/dates";
import { pickCategory } from "@/lib/finance/pick-category";
import type { FinanceAction } from "@/lib/finance/schemas";
import type { FinanceStore } from "@/lib/finance/store";
import type { CategoryRecord, TransactionDraft, TransactionRecord } from "@/lib/finance/types";
import { userFacingError } from "@/lib/telegram/messages";

/** Names that say nothing about the payment, so the category stands in for them. */
const VAGUE_DESCRIPTION = /^(?:paid|payment|income|money|expense|spent|spending|spend|got paid|received)$/i;

/** "Gym in Fitness" saved in Fitness is just "Gym": the category isn't part of the name. */
function withoutCategory(description: string, category: string, type: TransactionDraft["transactionType"], custom: readonly CategoryRecord[]): string {
  const stated = categoryPhrase(description, type, custom);
  return stated?.category === category ? stated.item.charAt(0).toUpperCase() + stated.item.slice(1) : description;
}

type AiDraft = Extract<FinanceAction, { type: "create_transaction" }>["transactions"][number];

export function normalizeDrafts(
  drafts: AiDraft[],
  profile: UserProfile,
  today: string,
  custom: readonly CategoryRecord[] = [],
): { ok: true; drafts: TransactionDraft[] } | { ok: false; message: string } {
  const normalized: TransactionDraft[] = [];
  for (const draft of drafts) {
    const owned = custom.filter(item => item.userId === profile.profileId);
    // A kind of spending that fits none of their categories gets its own; it's made when the payment is saved.
    const known = normalizeCategory(draft.category, draft.transaction_type, owned) ?? categoryInWords(draft.category, draft.transaction_type, owned);
    const otherKind = known ? undefined : owned.find((item) => item.type !== draft.transaction_type && item.name.toLowerCase() === draft.category.trim().toLowerCase());
    if (otherKind) return { ok: false, message: `${otherKind.name} is one of your ${otherKind.type === "income" ? "income" : "spending"} categories.` };
    const fresh = known ? null : validateCategoryName(draft.category, draft.transaction_type, owned);
    if (fresh && !fresh.ok) return { ok: false, message: `“${draft.category.trim()}” can’t be a category name. ${fresh.message}` };
    const category = known ?? (fresh?.ok ? fresh.name : draft.category);
    const date = draft.date ?? today;
    if (!isSaneTransactionDate(date, today)) {
      return { ok: false, message: `I can't use ${date} as the transaction date.` };
    }
    normalized.push({
      transactionType: draft.transaction_type,
      amount: draft.amount,
      currency: draft.currency || profile.currency,
      category,
      description: VAGUE_DESCRIPTION.test(draft.description.trim()) ? category : withoutCategory(draft.description.trim(), category, draft.transaction_type, owned),
      date,
      paymentMethod: draft.payment_method?.trim() ?? "",
      notes: draft.notes?.trim() ?? "",
    });
  }
  return { ok: true, drafts: normalized };
}

type Rates = (target: string, sources: string[]) => Promise<Record<string, number> | null>;

/**
 * Payments in another currency are kept in the person's own at today's rate,
 * with what was actually paid in the note, so they count on Home, Activity and
 * Budgets straight away. Null when today's rate can't be read.
 */
export async function inOwnCurrency(drafts: TransactionDraft[], currency: string, rates: Rates): Promise<TransactionDraft[] | null> {
  const foreign = drafts.filter((draft) => draft.currency !== currency).map((draft) => draft.currency);
  if (!foreign.length) return drafts;
  const into = await rates(currency, foreign);
  if (!into) return null;
  return drafts.map((draft) => {
    const rate = into[draft.currency];
    if (draft.currency === currency || !rate) return draft;
    const paid = `Paid ${draft.currency} ${Number(draft.amount).toFixed(2)}`;
    return {
      ...draft,
      amount: Math.max(0.01, Math.round(Number(draft.amount) * rate * 100) / 100).toFixed(2),
      currency,
      notes: draft.notes ? `${draft.notes} · ${paid}` : paid,
    };
  });
}

export async function writeTransactions(input: {
  store: FinanceStore;
  userId: string;
  drafts: TransactionDraft[];
  sourcePrefix: string;
  createId: () => string;
  now: Date;
}): Promise<{
  succeeded: TransactionRecord[];
  failed: { description: string; message: string }[];
}> {
  const succeeded: TransactionRecord[] = [];
  const failed: { description: string; message: string }[] = [];
  for (const [index, draft] of input.drafts.entries()) {
    const sourceUpdateId = `${input.sourcePrefix}:${index}`;
    try {
      const existing = (await input.store.findTransactionsBySource(input.userId, sourceUpdateId))
        .filter((item) => item.status === "active")
        .sort((left, right) => left.rowNumber - right.rowNumber);
      if (existing.length > 0) {
        succeeded.push(existing[0]);
        continue;
      }
      // Built-in categories need no lookup; anything else is found or made first.
      // A name with a known word in it ("MTN shares") goes under that word's category instead of becoming a new one.
      let category = normalizeCategory(draft.category, draft.transactionType);
      if (!category) {
        const custom = await readCategories(input.store, input.userId);
        category = normalizeCategory(draft.category, draft.transactionType, custom) ?? categoryInWords(draft.category, draft.transactionType, custom);
      }
      if (!category) {
        const picked = await pickCategory({ store: input.store, userId: input.userId, raw: draft.category, type: draft.transactionType, createId: input.createId, now: input.now });
        if (!picked.ok) {
          failed.push({ description: draft.description, message: picked.message });
          continue;
        }
        category = picked.name;
      }
      const timestamp = input.now.toISOString();
      await input.store.appendTransaction({
        transactionId: input.createId(),
        createdAt: timestamp,
        transactionDate: draft.date,
        userId: input.userId,
        type: draft.transactionType,
        amount: draft.amount,
        currency: draft.currency,
        category,
        description: draft.description,
        paymentMethod: draft.paymentMethod,
        notes: draft.notes,
        status: "active",
        updatedAt: timestamp,
        sourceUpdateId,
      });
      const after = (await input.store.findTransactionsBySource(input.userId, sourceUpdateId))
        .filter((item) => item.status === "active")
        .sort((left, right) => left.rowNumber - right.rowNumber);
      const keeper = after[0];
      if (!keeper) {
        failed.push({
          description: draft.description,
          message: "I couldn't confirm the spreadsheet write.",
        });
        continue;
      }
      for (const extra of after.slice(1)) {
        await input.store.updateTransaction(input.userId, extra.transactionId, { status: "deleted" });
      }
      succeeded.push(keeper);
    } catch (error) {
      failed.push({ description: draft.description, message: userFacingError(error) });
    }
  }
  return { succeeded, failed };
}

export function findCandidates(
  transactions: TransactionRecord[],
  query: {
    transactionId?: string | null;
    descriptionQuery?: string | null;
    undoLast?: boolean;
    type?: "income" | "expense";
  },
): TransactionRecord[] {
  const sorted = transactions
    .filter((item) => item.status === "active")
    .sort((left, right) => {
      const byDate = right.transactionDate.localeCompare(left.transactionDate);
      if (byDate !== 0) return byDate;
      return right.createdAt.localeCompare(left.createdAt);
    });
  // "Undo" means the entry they added last, whatever its date or kind.
  if (query.undoLast) {
    const latest = [...sorted]
      .filter((item) => !query.type || item.type === query.type)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    return latest ? [latest] : [];
  }
  if (query.transactionId) {
    return sorted.filter((item) => matchesTransactionId(item.transactionId, query.transactionId ?? ""));
  }
  const needle = query.descriptionQuery?.trim().toLowerCase();
  if (!needle) return [];
  return sorted.filter(
    (item) =>
      item.description.toLowerCase().includes(needle) || item.category.toLowerCase() === needle,
  );
}

export function matchesTransactionId(recordId: string, query: string): boolean {
  if (recordId === query) return true;
  const compactQuery = query.replace(/-/g, "").toLowerCase();
  if (compactQuery.length < 8 || !/^[a-f0-9]+$/.test(compactQuery)) return false;
  return recordId.replace(/-/g, "").toLowerCase().startsWith(compactQuery);
}

export function describeCandidates(matches: TransactionRecord[]): string {
  const lines = ["I found more than one match. Tell me which one you mean:"];
  matches.slice(0, 5).forEach((match, index) => {
    lines.push(
      `${index + 1}. ${match.transactionDate} · ${match.amount} ${match.currency} · ${match.category} · ${match.description} · ${match.transactionId}`,
    );
  });
  if (matches.length > 5) lines.push(`${matches.length - 5} more not shown.`);
  return lines.join("\n");
}
