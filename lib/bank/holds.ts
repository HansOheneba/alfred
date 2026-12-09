import type { UserProfile } from "@/lib/config";
import { zonedYmd } from "@/lib/finance/dates";
import { mightBeTransferSide, pairAutomationTransfers } from "./automation-transfers";
import { logAutomatically, settleHeld, type IngestDeps, type IngestOutcome } from "./ingest";
import type { BankMessage } from "./store";

/**
 * How long a text that may be one side of a transfer waits, unseen, for its
 * other side. Both texts of a move usually arrive within a minute.
 */
export const HOLD_MS = 3 * 60_000;

/**
 * Settles an automation text nothing has paired: held when it may be one side
 * of a transfer, otherwise matched or filed by a payee the person told Alfred
 * to always file. Anything else waits for the person's reason, until midnight.
 */
export async function holdOrWait(deps: IngestDeps, profile: UserProfile, message: BankMessage): Promise<IngestOutcome> {
  if (mightBeTransferSide(message, await deps.bank.routes(profile.profileId))) {
    const heldUntil = new Date(deps.now.getTime() + HOLD_MS).toISOString();
    await deps.bank.updateMessage(profile.profileId, message.id, { heldUntil });
    return { message: { ...message, heldUntil }, outcome: "needs_label", feeRecorded: Boolean(message.feeTransactionId) };
  }
  return settleHeld(deps, profile, message, { merchants: false });
}

/**
 * Releases held texts whose wait is over: one that found its other side in the
 * meantime is already a transfer; one still alone is settled as if it had just
 * arrived, so it waits for a reason. Returns how many were released.
 */
export async function releaseDueHolds(deps: IngestDeps, profile: UserProfile): Promise<number> {
  let released = 0;
  for (const held of await deps.bank.heldMessages(profile.profileId)) {
    if (Date.parse(held.heldUntil ?? "") > deps.now.getTime()) break;
    released += 1;
    if (held.status !== "needs_label" || held.kind !== "payment" || held.transactionId) {
      await deps.bank.updateMessage(profile.profileId, held.id, { heldUntil: null });
      continue;
    }
    const { paired } = await pairAutomationTransfers(deps.bank, profile.profileId, [held.id]);
    if (!paired.has(held.id)) await settleHeld(deps, profile, held, { merchants: false });
  }
  return released;
}

/** An automation text still waiting for its reason, not held for its other side. */
export function waitingForReason(message: BankMessage): boolean {
  return message.channel === "shortcut" && message.kind === "payment" && message.status === "needs_label" && !message.transactionId && !message.heldUntil;
}

/**
 * At midnight in the person's own time zone, every automation text still
 * waiting from an earlier day is logged as Alfred's best guess: an entry they
 * told Alfred about, a payee they always file one way, a well-known merchant,
 * or else money in or money out. Running it again changes nothing. Returns
 * the texts it logged.
 */
export async function logOvernight(deps: IngestDeps, profile: UserProfile): Promise<BankMessage[]> {
  const today = zonedYmd(deps.now, profile.timezone);
  const logged: BankMessage[] = [];
  for (const message of await deps.bank.listMessages(profile.profileId, "needs_label")) {
    const arrived = message.createdAt ?? message.occurredAt;
    if (!waitingForReason(message) || zonedYmd(new Date(arrived), profile.timezone) >= today) continue;
    const settled = await settleHeld(deps, profile, message, { merchants: true });
    logged.push(settled.outcome === "needs_label" ? (await logAutomatically(deps, profile, settled.message)).message : settled.message);
  }
  return logged;
}
