import type { UserProfile } from "@/lib/config";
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
 * of a transfer, otherwise matched, filed by a known payee, or logged as money
 * in or out. Automation never asks what a payment was for.
 */
export async function holdOrLog(deps: IngestDeps, profile: UserProfile, message: BankMessage): Promise<IngestOutcome> {
  if (mightBeTransferSide(message, await deps.bank.routes(profile.profileId))) {
    const heldUntil = new Date(deps.now.getTime() + HOLD_MS).toISOString();
    await deps.bank.updateMessage(profile.profileId, message.id, { heldUntil });
    return { message: { ...message, heldUntil }, outcome: "needs_label", feeRecorded: Boolean(message.feeTransactionId) };
  }
  return logUnexplained(deps, profile, message);
}

async function logUnexplained(deps: IngestDeps, profile: UserProfile, message: BankMessage): Promise<IngestOutcome> {
  const settled = await settleHeld(deps, profile, message);
  return settled.outcome === "needs_label" && settled.message.kind === "payment" ? logAutomatically(deps, profile, settled.message) : settled;
}

/**
 * Releases held texts whose wait is over: one that found its other side in the
 * meantime is already a transfer; one still alone is settled as if it had just
 * arrived. Returns how many were released.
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
    if (!paired.has(held.id)) await logUnexplained(deps, profile, held);
  }
  return released;
}
