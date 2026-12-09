import type { BankMessage, BankStore, TransferRoute } from "./store";
import { accountOf } from "./parse";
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

/** A route Alfred has learned: from one place to another of the person's own. Texts from an unnamed sender never make one. */
export const routeOf = (outgoing: Pick<BankMessage, "source">, incoming: Pick<BankMessage, "source">) =>
  outgoing.source === "other" || incoming.source === "other" ? null : `${outgoing.source}>${incoming.source}`;
export const knownRoutes = (routes: TransferRoute[]) => new Set(routes.filter((route) => route.known).map((route) => `${route.from}>${route.to}`));

/** A bank, wallet or payment rail named where a person or shop would be: "Credit.Inv", "Hubtel wallet", "ABSA BANK". */
const RAIL_NAME = /credit[.\s_-]*inv|\bwallet\b|\bbank\b|^\s*(?:hubtel|absa|momo|mtn mobile money)\b/i;
export const railNamed = (message: Pick<BankMessage, "counterparty">) => RAIL_NAME.test(message.counterparty);

/**
 * Could be one side of a transfer between the person's own money, so it waits
 * for its other side before showing: a payment or wallet named instead of a
 * person or shop, a bank text that names nobody, or a place on a route Alfred has learned.
 */
export function mightBeTransferSide(message: BankMessage, routes: TransferRoute[]): boolean {
  if (message.channel !== "shortcut" || message.kind !== "payment" || message.status !== "needs_label" || message.transactionId) return false;
  // A bank text that names nobody ("debited to your account ending 1234") is usually money moving between accounts.
  if (railNamed(message) || isBank(message.source) && !message.counterparty.trim()) return true;
  return routes.some((route) => route.known && (message.direction === "out" ? route.from : route.to) === message.source);
}

/** Still open to pairing: unexplained, or marked as own money but not yet matched to its other side. */
const open = (message: BankMessage) => message.channel === "shortcut" &&
  (message.kind === "payment" && message.status === "needs_label" && !message.transactionId || message.kind === "transfer_own" && message.status === "transfer");

/** How late one side's text can arrive: some providers text hours after the money moved. */
export const LATE_MS = 24 * 3_600_000;
const withinLate = (a: BankMessage, b: BankMessage) => Math.abs(Date.parse(a.occurredAt) - Date.parse(b.occurredAt)) <= LATE_MS;

/**
 * Whether two texts are the two sides of one transfer. Within ten minutes,
 * proof they belong together or a known rail bridge is enough. A side that
 * arrives later, up to a day, needs proof in the texts themselves: being
 * marked as own money, or equal amounts on a rail, says nothing about which
 * text it goes with.
 */
function sidesOfOne(outgoing: BankMessage, incoming: BankMessage, ownNames: string[], routes: ReadonlySet<string> = new Set()): boolean {
  if (outgoing.direction !== "out" || incoming.direction !== "in" || !pairable(outgoing, incoming) || !differentPlaces(outgoing, incoming)) return false;
  if (withinWindow(outgoing, incoming)) return positiveOwnTransferEvidence(outgoing, incoming, ownNames) || railBridge(outgoing, incoming) || routes.has(routeOf(outgoing, incoming) ?? "");
  return withinLate(outgoing, incoming) && positiveOwnTransferEvidence({ ...outgoing, kind: "payment" }, { ...incoming, kind: "payment" }, ownNames);
}

/**
 * Both sides of a transfer between the person's own money, read from automation
 * texts alone. No saved accounts: the texts must come from different places,
 * match in amount (less any fee the sender took), and carry proof they belong
 * together. A side with more than one possible partner pairs with none.
 * `logged` are texts the automation already logged as money in or out, which a
 * late other side may still turn out to belong to.
 */
export function automationTransferPairs(fresh: BankMessage[], nearby: BankMessage[], ownNames: string[], logged: ReadonlySet<string> = new Set(), routes: ReadonlySet<string> = new Set()): AutomationPair[] {
  // A side already joined to its other side is settled: it can't be claimed again, or stand in the way of a new pair.
  const moved = nearby.filter((message) => message.channel === "shortcut" && message.kind === "transfer_own" && message.status === "transfer");
  const partnered = (side: BankMessage) => moved.some((other) => other.id !== side.id && pairable(side, other) && differentPlaces(side, other) && withinLate(side, other));
  const pool = nearby.filter((message) => (open(message) || logged.has(message.id)) && !(message.kind === "transfer_own" && partnered(message)));
  const freshIds = new Set(fresh.map((message) => message.id));
  const possible: AutomationPair[] = [];
  for (const a of pool) for (const b of pool) {
    if (!(freshIds.has(a.id) || freshIds.has(b.id))) continue;
    if (a.kind === "transfer_own" && b.kind === "transfer_own") continue;
    if (sidesOfOne(a, b, ownNames, routes)) possible.push({ outgoing: a, incoming: b });
  }
  // Every pair involving either side, including ones with no new text, so an older open text can't be claimed twice.
  // A side already marked as own money beside an opposite text it could belong to may be joined to it (the person said
  // so in Chat, with no proof in the texts): a third text never takes it, or one side would cancel out two.
  const joined = (side: BankMessage, other: BankMessage) => other.kind === "transfer_own" && pairable(side, other) && withinLate(side, other);
  return possible.filter(({ outgoing, incoming }) =>
    !pool.some((other) => other.id !== incoming.id && other.id !== outgoing.id && (sidesOfOne(outgoing, other, ownNames, routes) || outgoing.kind === "transfer_own" && joined(outgoing, other))) &&
    !pool.some((other) => other.id !== outgoing.id && other.id !== incoming.id && (sidesOfOne(other, incoming, ownNames, routes) || incoming.kind === "transfer_own" && joined(incoming, other))));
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
export function movedBetween(outgoing: string, incoming: string): string {
  return outgoing === incoming ? `between your ${outgoing} accounts` : `from ${outgoing} to ${incoming}`;
}

/**
 * Pairs new automation texts with their other side and marks both as the
 * person's own money moving. Any fee was already logged as spending at intake.
 * Names on a proven pair are remembered as the person's own, so a later single
 * side that names them counts as their own money too. `logged` maps texts the
 * automation already logged to their entry; one that pairs loses its entry,
 * returned for the caller to take out. Returns the paired ids.
 */
export async function pairAutomationTransfers(bank: BankStore, ownerId: string, freshIds: string[], logged: ReadonlyMap<string, string> = new Map()): Promise<{ paired: Set<string>; released: string[] }> {
  const paired = new Set<string>(), released: string[] = [];
  if (!freshIds.length) return { paired, released };
  const fresh = (await Promise.all(freshIds.map((id) => bank.getMessage(ownerId, id)))).filter((row): row is BankMessage => row !== null);
  const times = fresh.map((row) => Date.parse(row.occurredAt)).filter(Number.isFinite);
  if (!times.length) return { paired, released };
  // Twice the late window, so a nearby side's own partner is seen too.
  const nearby = await bank.listBetween(ownerId, new Date(Math.min(...times) - 2 * LATE_MS).toISOString(), new Date(Math.max(...times) + 2 * LATE_MS).toISOString());
  const names = await bank.accountNames(ownerId);
  const routes = knownRoutes(await bank.routes(ownerId));
  for (const pair of automationTransferPairs(fresh, nearby, names, new Set(logged.keys()), routes)) {
    for (const side of [pair.outgoing, pair.incoming]) {
      const entry = logged.get(side.id);
      await bank.updateMessage(ownerId, side.id, entry ? { kind: "transfer_own", status: "transfer", transactionId: null, heldUntil: null } : { kind: "transfer_own", status: "transfer", heldUntil: null });
      if (entry) released.push(entry);
      paired.add(side.id);
    }
    for (const name of namesInPair(pair)) await bank.addAccountName(ownerId, name);
    // A pair the texts proved teaches the route, so the next move along it needs no proof.
    const route = routeOf(pair.outgoing, pair.incoming);
    if (route && !routes.has(route)) await bank.rememberRoute(ownerId, pair.outgoing.source, pair.incoming.source, "known");
  }
  return { paired, released };
}

/**
 * The other side a text marked as a transfer was paired with, found the way
 * Chat draws the pair as one card: the opposite side, the same money, within a
 * day, closest first. Null when it stands alone.
 */
export async function transferPartner(bank: BankStore, ownerId: string, side: BankMessage): Promise<BankMessage | null> {
  const at = Date.parse(side.occurredAt);
  const moved = (message: BankMessage) => message.channel === "shortcut" && message.kind === "transfer_own" && message.status === "transfer";
  if (!moved(side) || !Number.isFinite(at)) return null;
  const nearby = await bank.listBetween(ownerId, new Date(at - LATE_MS).toISOString(), new Date(at + LATE_MS).toISOString());
  const apart = (message: BankMessage) => Math.abs(Date.parse(message.occurredAt) - at);
  return nearby.filter((other) => other.id !== side.id && moved(other) && pairable(side, other) && withinLate(side, other))
    .sort((a, b) => apart(a) - apart(b) || a.id.localeCompare(b.id))[0] ?? null;
}
