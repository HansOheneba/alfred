import type { UserProfile } from "@/lib/config";
import { isUncategorized, normalizeCategory, readCategories } from "@/lib/finance/categories";
import { formatAmount, toMinor } from "@/lib/finance/money";
import type { FinanceStore } from "@/lib/finance/store";
import { routeOf, transferPartner } from "./automation-transfers";
import { applyLabel, loggedAutomatically, logWaiting, type IngestDeps } from "./ingest";
import { BETWEEN_ACCOUNTS, reasonChoices } from "./reason-choices";
import { answeredCategory } from "./reply";
import type { BankMessage } from "./store";

export type ReasonNow = { direction: "in" | "out"; current: string | null };
export type ReasonChange = { ok: true; text: string; redraw: string[] } | { ok: false; text: string };

export const NOT_CHANGEABLE = "Only a payment logged from a text can be changed here.";

const fromText = (message: BankMessage) => message.channel === "shortcut" || message.channel === "mac";
const waiting = (message: BankMessage) => fromText(message) && ["payment", "card_hold"].includes(message.kind) && message.status === "needs_label";
const movedFromText = (message: BankMessage) => (message.channel === "shortcut" || message.channel === "mac") && message.kind === "transfer_own" && message.status === "transfer";

async function loggedEntry(ledger: FinanceStore, ownerId: string, message: BankMessage) {
  if (!message.transactionId) return null;
  return (await ledger.findTransactionsBySource(ownerId, `bank:${message.id}`)).find((row) => row.transactionId === message.transactionId && row.status === "active") ?? null;
}

export async function reasonNow(ledger: FinanceStore, ownerId: string, message: BankMessage): Promise<ReasonNow | null> {
  const direction = message.direction === "out" ? "out" : "in";
  if (movedFromText(message)) return { direction, current: BETWEEN_ACCOUNTS };
  if (waiting(message)) return { direction, current: null };
  if (!loggedAutomatically(message)) return null;
  const entry = await loggedEntry(ledger, ownerId, message);
  if (!entry) return null;
  return { direction, current: reasonChoices(direction).includes(entry.category) ? entry.category : null };
}

export async function fileAsSaid(deps: Pick<IngestDeps, "bank" | "ledger">, ownerId: string, message: BankMessage, text: string): Promise<string | null> {
  if (message.ownerId !== ownerId || !loggedAutomatically(message)) return null;
  const custom = (await readCategories(deps.ledger, ownerId)).filter((category) => category.userId === ownerId);
  const answer = answeredCategory(text, message, custom);
  const entry = answer && await loggedEntry(deps.ledger, ownerId, message);
  if (!entry || entry.type !== (message.direction === "out" ? "expense" : "income") || toMinor(entry.amount) <= 0 || !isUncategorized(entry.category) && !answer.corrects) return null;
  if (answer.category !== entry.category) await deps.ledger.updateTransaction(ownerId, entry.transactionId, { category: answer.category });
  return `Filed ${formatAmount(message.amount, message.currency)} under ${answer.category}.`;
}

export async function changeReason(deps: IngestDeps, profile: UserProfile, messageId: string, choice: string): Promise<ReasonChange> {
  const ownerId = profile.profileId;
  const message = await deps.bank.getMessage(ownerId, messageId);
  const now = message ? await reasonNow(deps.ledger, ownerId, message) : null;
  if (!message || !now) return { ok: false, text: NOT_CHANGEABLE };
  if (!reasonChoices(now.direction).includes(choice)) return { ok: false, text: "That isn't one of the choices." };
  if (now.current === choice) return { ok: false, text: `It's already ${choice}.` };
  if (waiting(message)) await deps.bank.updateMessage(ownerId, message.id, { heldUntil: null });

  if (choice === BETWEEN_ACCOUNTS) {
    const moved = await applyLabel(deps, profile, message.id, { kind: "transfer" }, { learn: false });
    return moved.ok ? { ok: true, text: moved.text, redraw: [message.id] } : moved;
  }

  if (movedFromText(message)) {
    const partner = await transferPartner(deps.bank, ownerId, message);
    if (partner) {
      await deps.bank.updateMessage(ownerId, partner.id, { kind: "payment", status: "needs_label", transactionId: null, heldUntil: null });
      await logWaiting(deps, profile, { ...partner, kind: "payment", status: "needs_label" });
      const [outgoing, incoming] = message.direction === "out" ? [message, partner] : [partner, message];
      if (routeOf(outgoing, incoming)) await deps.bank.rememberRoute(ownerId, outgoing.source, incoming.source, "forget");
    }
    await deps.bank.updateMessage(ownerId, message.id, { kind: "payment", status: "needs_label", transactionId: null });
    return refile(deps, profile, message.id, choice, partner ? [message.id, partner.id] : [message.id]);
  }

  if (waiting(message)) return refile(deps, profile, message.id, choice, [message.id]);

  const type = message.direction === "out" ? "expense" : "income";
  const category = normalizeCategory(choice, type, await readCategories(deps.ledger, ownerId));
  const entry = await loggedEntry(deps.ledger, ownerId, message);
  if (!category || !entry) return { ok: false, text: NOT_CHANGEABLE };
  if (entry.type === type && toMinor(entry.amount) > 0) {
    await deps.ledger.updateTransaction(ownerId, entry.transactionId, { category });
    return { ok: true, text: `Filed ${formatAmount(message.amount, message.currency)} under ${category}.`, redraw: [message.id] };
  }
  await deps.ledger.updateTransaction(ownerId, entry.transactionId, { status: "deleted" });
  await deps.bank.updateMessage(ownerId, message.id, { status: "needs_label", transactionId: null });
  return refile(deps, profile, message.id, choice, [message.id]);
}

async function refile(deps: IngestDeps, profile: UserProfile, messageId: string, category: string, redraw: string[]): Promise<ReasonChange> {
  const filed = await applyLabel(deps, profile, messageId, { kind: "category", category }, { learn: false });
  if (!filed.ok) throw new Error(`A logged text couldn't be filed again: ${filed.text}`);
  return { ok: true, text: filed.text, redraw };
}
