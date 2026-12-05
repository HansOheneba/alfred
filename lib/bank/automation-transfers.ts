import type { BankMessage, BankStore } from "./store";
import { accountOf, sourceName } from "./parse";
import { classifyPayee } from "./payees";
import { learnable, titleCase } from "./ingest";
import { pairable, positiveOwnTransferEvidence, sameMoney, withinWindow } from "./own-transfers";

export type AutomationPair = { outgoing: BankMessage; incoming: BankMessage };

const WALLETS = new Set(["momo", "hubtel"]);
const isBank = (source: string) => !WALLETS.has(source) && source !== "other";

/** Texts from different places: another bank or wallet, or the same bank with a different account ending. */
function differentPlaces(a: BankMessage, b: BankMessage): boolean {
  if (a.source !== b.source) return true;
  const left = accountOf(a.raw), right = accountOf(b.raw);
  return left !== null && right !== null && left !== right;
}

/** Money sent from a bank reaches MoMo under the bank rail's Credit.Inv name; money sent from MoMo names the bank it went to. */
function railBridge(outgoing: BankMessage, incoming: BankMessage): boolean {
  if (isBank(outgoing.source) && incoming.source === "momo" && /^credit[.\s_-]*inv\.?$/i.test(incoming.counterparty.trim()) && sameMoney(outgoing, incoming)) return true;
  return outgoing.source === "momo" && isBank(incoming.source) && /\bbank\b/i.test(outgoing.counterparty);
}

/** Still open to pairing: unexplained, or marked as own money but not yet matched to its other side. */
const open = (message: BankMessage) => message.channel === "shortcut" && message.readBy === "rules" &&
  (message.kind === "payment" && message.status === "needs_label" && !message.transactionId || message.kind === "transfer_own" && message.status === "transfer");

/**
 * Both sides of a transfer between the person's own money, read from automation
 * texts alone. No saved accounts: the texts must come from different places,
 * match in amount (less any fee the sender took), arrive within ten minutes,
 * and carry proof they belong together. A side with more than one possible
 * partner pairs with none.
 */
export function automationTransferPairs(fresh: BankMessage[], nearby: BankMessage[], ownNames: string[]): AutomationPair[] {
  const pool = nearby.filter(open);
  const freshIds = new Set(fresh.map((message) => message.id));
  const possible: AutomationPair[] = [];
  for (const a of pool) for (const b of pool) {
    if (a.direction !== "out" || b.direction !== "in" || !(freshIds.has(a.id) || freshIds.has(b.id))) continue;
    if (a.kind === "transfer_own" && b.kind === "transfer_own") continue;
    if (!pairable(a, b) || !withinWindow(a, b) || !differentPlaces(a, b)) continue;
    if (!positiveOwnTransferEvidence(a, b, ownNames) && !railBridge(a, b)) continue;
    possible.push({ outgoing: a, incoming: b });
  }
  // Every pair involving either side, including ones with no new text, so an older open text can't be claimed twice.
  const rivals = (id: string) => pool.filter((other) => other.id !== id);
  return possible.filter(({ outgoing, incoming }) =>
    possible.filter((row) => row.outgoing.id === outgoing.id).length === 1 &&
    possible.filter((row) => row.incoming.id === incoming.id).length === 1 &&
    !rivals(outgoing.id).some((other) => other.id !== incoming.id && other.direction === "in" && pairable(outgoing, other) && withinWindow(outgoing, other) && differentPlaces(outgoing, other) && (positiveOwnTransferEvidence(outgoing, other, ownNames) || railBridge(outgoing, other))) &&
    !rivals(incoming.id).some((other) => other.id !== outgoing.id && other.direction === "out" && pairable(other, incoming) && withinWindow(other, incoming) && differentPlaces(other, incoming) && (positiveOwnTransferEvidence(other, incoming, ownNames) || railBridge(other, incoming))));
}

/** Words that mark a bank, wallet, card or payment rail, never a person: "Hubtel Wallet", "Credit.Inv", "ABSA BANK". */
const NOT_A_PERSON = /\b(?:bank|wallet|momo|mtn|mobile|money|hubtel|absa|gcb|credit|inv|card|prepaid|visa|ltd|limited|ghana|merchant|pay|transfer|account)\b/i;

/** Two to five plain words of letters, like "AKUA SAMPLE": what a wallet or bank shows as its holder's name. */
const looksLikePersonName = (name: string) => /^[A-Za-z][A-Za-z'-]+(?:\s+[A-Za-z][A-Za-z'-]+){1,4}$/.test(name) && !NOT_A_PERSON.test(name);

/** A person's name a paired text carries: who received on the sending side, who sent on the receiving side. */
export function namesInPair(pair: AutomationPair): string[] {
  return [pair.outgoing.counterparty, pair.incoming.counterparty]
    .map((name) => name.trim().replace(/\s+/g, " "))
    .filter((name) => looksLikePersonName(name) && learnable(name) && classifyPayee(name).kind === "person")
    .map(titleCase);
}

/** How Chat names the two places: "from Absa to MoMo", or "between your Absa accounts". */
export function movedBetween(outgoingSource: string, incomingSource: string): string {
  return outgoingSource === incomingSource ? `between your ${sourceName(outgoingSource)} accounts` : `from ${sourceName(outgoingSource)} to ${sourceName(incomingSource)}`;
}

/**
 * Pairs new automation texts with their other side and marks both as the
 * person's own money moving. Any fee was already logged as spending at intake.
 * Names on a proven pair are remembered as the person's own, so a later single
 * side that names them counts as their own money too. Returns the paired ids.
 */
export async function pairAutomationTransfers(bank: BankStore, ownerId: string, freshIds: string[]): Promise<Set<string>> {
  const paired = new Set<string>();
  if (!freshIds.length) return paired;
  const fresh = (await Promise.all(freshIds.map((id) => bank.getMessage(ownerId, id)))).filter((row): row is BankMessage => row !== null);
  if (!fresh.length) return paired;
  const times = fresh.map((row) => Date.parse(row.occurredAt)).filter(Number.isFinite);
  if (!times.length) return paired;
  const nearby = await bank.listBetween(ownerId, new Date(Math.min(...times) - 600_000).toISOString(), new Date(Math.max(...times) + 600_000).toISOString());
  const names = await bank.accountNames(ownerId);
  for (const pair of automationTransferPairs(fresh, nearby, names)) {
    for (const side of [pair.outgoing, pair.incoming]) {
      await bank.updateMessage(ownerId, side.id, { kind: "transfer_own", status: "transfer" });
      paired.add(side.id);
    }
    for (const name of namesInPair(pair)) await bank.addAccountName(ownerId, name);
  }
  return paired;
}
