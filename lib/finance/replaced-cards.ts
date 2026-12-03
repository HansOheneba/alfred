import type { FinanceStore } from "@/lib/finance/store";
import type { PendingActionRecord } from "@/lib/finance/types";

/**
 * True when a newer card was shown in the same chat after this one. A card stays open through any
 * number of ordinary messages; only a newer card, answered or not, takes its place.
 */
export function replacedByNewerCard(card: PendingActionRecord, all: readonly PendingActionRecord[]): boolean {
  const later = (other: PendingActionRecord) => other.createdAt > card.createdAt || (other.createdAt === card.createdAt && other.rowNumber > card.rowNumber);
  return all.some((other) => other.actionId !== card.actionId && other.userId === card.userId && other.chatId === card.chatId && other.actionType !== "account_rule_command" && later(other));
}

/**
 * Closes every open card in this chat that a newer one replaced, so it reads as not saved everywhere and
 * no tap can save it. Turns that finish out of order still leave only the newest card open.
 */
export async function closeReplacedCards(store: FinanceStore, userId: string, chatId: string): Promise<void> {
  const all = await store.listPendingActions(userId);
  const replaced = all.filter((card) => card.userId === userId && card.chatId === chatId && card.status === "pending" && card.actionType !== "account_rule_command" && replacedByNewerCard(card, all));
  await Promise.all(replaced.map((card) => store.updatePendingAction(card.actionId, { status: "expired" }, userId)));
}
