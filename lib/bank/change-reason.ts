import type { UserProfile } from "@/lib/config";
import { normalizeCategory, readCategories } from "@/lib/finance/categories";
import { formatAmount, toMinor } from "@/lib/finance/money";
import type { FinanceStore } from "@/lib/finance/store";
import { routeOf, transferPartner } from "./automation-transfers";
import { applyLabel, loggedAutomatically, type IngestDeps } from "./ingest";
import { BETWEEN_ACCOUNTS, reasonChoices } from "./reason-choices";
import type { BankMessage } from "./store";

/** Which way a logged text's money went, and which of its choices it counts as now (null when none, like Money in). */
export type ReasonNow = { direction: "in" | "out"; current: string | null };
/** A change made, and the texts whose Chat cards must be drawn again; or why nothing changed. */
export type ReasonChange = { ok: true; text: string; redraw: string[] } | { ok: false; text: string };

export const NOT_CHANGEABLE = "Only a payment logged from a text can be changed here.";

/** A text the automation marked as money moving between the person's own accounts. */
const movedFromText = (message: BankMessage) => (message.channel === "shortcut" || message.channel === "mac") && message.kind === "transfer_own" && message.status === "transfer";

/** The entry a logged text counts under. */
async function loggedEntry(ledger: FinanceStore, ownerId: string, message: BankMessage) {
  if (!message.transactionId) return null;
  return (await ledger.findTransactionsBySource(ownerId, `bank:${message.id}`)).find((row) => row.transactionId === message.transactionId && row.status === "active") ?? null;
}

/** What a text logged on its own can be changed to and what it is now; null when it can't be changed. */
export async function reasonNow(ledger: FinanceStore, ownerId: string, message: BankMessage): Promise<ReasonNow | null> {
  const direction = message.direction === "out" ? "out" : "in";
  if (movedFromText(message)) return { direction, current: BETWEEN_ACCOUNTS };
  if (!loggedAutomatically(message)) return null;
  const entry = await loggedEntry(ledger, ownerId, message);
  if (!entry) return null;
  return { direction, current: reasonChoices(direction).includes(entry.category) ? entry.category : null };
}

/**
 * Changes what a text logged on its own was, once: to Between my accounts, out
 * of it back to income or spending, or to another category. The payee is never
 * remembered and any fee keeps counting. A transfer Alfred paired from two texts
 * comes apart: this side counts as chosen and the other side waits for its own
 * reason again. Choosing what it already is changes nothing.
 */
export async function changeReason(deps: IngestDeps, profile: UserProfile, messageId: string, choice: string): Promise<ReasonChange> {
  const ownerId = profile.profileId;
  const message = await deps.bank.getMessage(ownerId, messageId);
  const now = message ? await reasonNow(deps.ledger, ownerId, message) : null;
  if (!message || !now) return { ok: false, text: NOT_CHANGEABLE };
  if (!reasonChoices(now.direction).includes(choice)) return { ok: false, text: "That isn't one of the choices." };
  if (now.current === choice) return { ok: false, text: `It's already ${choice}.` };

  if (choice === BETWEEN_ACCOUNTS) {
    const moved = await applyLabel(deps, profile, message.id, { kind: "transfer" }, { learn: false });
    return moved.ok ? { ok: true, text: moved.text, redraw: [message.id] } : moved;
  }

  if (movedFromText(message)) {
    const partner = await transferPartner(deps.bank, ownerId, message);
    if (partner) {
      await deps.bank.updateMessage(ownerId, partner.id, { kind: "payment", status: "needs_label", transactionId: null, heldUntil: null });
      // The person said this wasn't their own money moving, so the route isn't taken as known any more.
      const [outgoing, incoming] = message.direction === "out" ? [message, partner] : [partner, message];
      if (routeOf(outgoing, incoming)) await deps.bank.rememberRoute(ownerId, outgoing.source, incoming.source, "forget");
    }
    await deps.bank.updateMessage(ownerId, message.id, { kind: "payment", status: "needs_label", transactionId: null });
    return refile(deps, profile, message.id, choice, partner ? [message.id, partner.id] : [message.id]);
  }

  // Logged as income or spending: the same entry moves to the new category.
  const type = message.direction === "out" ? "expense" : "income";
  const category = normalizeCategory(choice, type, await readCategories(deps.ledger, ownerId));
  const entry = await loggedEntry(deps.ledger, ownerId, message);
  if (!category || !entry) return { ok: false, text: NOT_CHANGEABLE };
  if (entry.type === type && toMinor(entry.amount) > 0) {
    await deps.ledger.updateTransaction(ownerId, entry.transactionId, { category });
    return { ok: true, text: `Filed ${formatAmount(message.amount, message.currency)} under ${category}.`, redraw: [message.id] };
  }
  // Filed another way, like a refund lowering spending: it's filed again from the start.
  await deps.ledger.updateTransaction(ownerId, entry.transactionId, { status: "deleted" });
  await deps.bank.updateMessage(ownerId, message.id, { status: "needs_label", transactionId: null });
  return refile(deps, profile, message.id, choice, [message.id]);
}

/** Files a text that was just reopened under the chosen category, as its own new entry. */
async function refile(deps: IngestDeps, profile: UserProfile, messageId: string, category: string, redraw: string[]): Promise<ReasonChange> {
  const filed = await applyLabel(deps, profile, messageId, { kind: "category", category }, { learn: false });
  // A reopened text left unfiled would count for nothing: throwing undoes the whole change.
  if (!filed.ok) throw new Error(`A logged text couldn't be filed again: ${filed.text}`);
  return { ok: true, text: filed.text, redraw };
}
