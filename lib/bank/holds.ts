import type { UserProfile } from "@/lib/config";
import { zonedYmd } from "@/lib/finance/dates";
import { mightBeTransferSide, pairAutomationTransfers } from "./automation-transfers";
import { findManualMatch, logAutomatically, settleHeld, waitsForCategory, type IngestDeps, type IngestOutcome } from "./ingest";
import type { BankMessage } from "./store";

export const HOLD_MS = 3 * 60_000;

export async function holdOrWait(deps: IngestDeps, profile: UserProfile, message: BankMessage): Promise<IngestOutcome> {
  if (mightBeTransferSide(message, await deps.bank.routes(profile.profileId))) {
    const heldUntil = new Date(deps.now.getTime() + HOLD_MS).toISOString();
    await deps.bank.updateMessage(profile.profileId, message.id, { heldUntil });
    return { message: { ...message, heldUntil }, outcome: "needs_label", feeRecorded: Boolean(message.feeTransactionId) };
  }
  return settleHeld(deps, profile, message);
}

export async function releaseDueHolds(deps: IngestDeps, profile: UserProfile): Promise<number> {
  let released = 0;
  for (const held of await deps.bank.heldMessages(profile.profileId)) {
    if (Date.parse(held.heldUntil ?? "") > deps.now.getTime()) break;
    released += 1;
    if (held.status !== "needs_label" || held.kind !== "payment") {
      await deps.bank.updateMessage(profile.profileId, held.id, { heldUntil: null });
      continue;
    }
    const { paired, released: entries } = await pairAutomationTransfers(deps.bank, profile.profileId, [held.id]);
    for (const transactionId of entries) await deps.ledger.updateTransaction(profile.profileId, transactionId, { status: "deleted" });
    if (!paired.has(held.id)) await settleHeld(deps, profile, held);
  }
  return released;
}

export function waitingForReason(message: BankMessage): boolean {
  return waitsForCategory(message) && !message.heldUntil;
}

export async function logOvernight(deps: IngestDeps, profile: UserProfile): Promise<BankMessage[]> {
  const today = zonedYmd(deps.now, profile.timezone);
  const logged: BankMessage[] = [];
  for (const message of await deps.bank.listMessages(profile.profileId, "needs_label")) {
    const arrived = message.createdAt ?? message.occurredAt;
    if (!waitingForReason(message)) continue;
    if (zonedYmd(new Date(arrived), profile.timezone) >= today) {
      if (message.transactionId && await findManualMatch(deps, profile, message)) logged.push((await settleHeld(deps, profile, message)).message);
      continue;
    }
    const settled = await settleHeld(deps, profile, message);
    logged.push(settled.outcome === "needs_label" ? (await logAutomatically(deps, profile, settled.message)).message : settled.message);
  }
  return logged;
}
