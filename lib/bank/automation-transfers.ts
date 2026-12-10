import type { BankMessage, BankStore, TransferRoute } from "./store";
import { accountOf } from "./parse";
import { classifyPayee } from "./payees";
import { learnable, titleCase } from "./ingest";
import { pairable, positiveOwnTransferEvidence, sameMoney, withinWindow } from "./own-transfers";

export type AutomationPair = { outgoing: BankMessage; incoming: BankMessage };

const WALLETS = new Set(["momo", "hubtel"]);
const isBank = (source: string) => !WALLETS.has(source) && source !== "other";

function differentPlaces(a: BankMessage, b: BankMessage): boolean {
  if (a.source !== b.source) return true;
  const left = accountOf(a.raw), right = accountOf(b.raw);
  return left !== null && right !== null && left !== right;
}

function railBridge(outgoing: BankMessage, incoming: BankMessage): boolean {
  if (isBank(outgoing.source) && incoming.source === "momo" && /^credit[.\s_-]*inv\.?$/i.test(incoming.counterparty.trim()) && sameMoney(outgoing, incoming)) return true;
  return outgoing.source === "momo" && isBank(incoming.source) && /\bbank\b/i.test(outgoing.counterparty);
}

export const routeOf = (outgoing: Pick<BankMessage, "source">, incoming: Pick<BankMessage, "source">) =>
  outgoing.source === "other" || incoming.source === "other" ? null : `${outgoing.source}>${incoming.source}`;
export const knownRoutes = (routes: TransferRoute[]) => new Set(routes.filter((route) => route.known).map((route) => `${route.from}>${route.to}`));

const RAIL_NAME = /credit[.\s_-]*inv|\bwallet\b|\bbank\b|^\s*(?:hubtel|absa|momo|mtn mobile money)\b/i;
export const railNamed = (message: Pick<BankMessage, "counterparty">) => RAIL_NAME.test(message.counterparty);

export function mightBeTransferSide(message: BankMessage, routes: TransferRoute[]): boolean {
  if (message.channel !== "shortcut" || message.kind !== "payment" || message.status !== "needs_label" || message.transactionId) return false;
  if (railNamed(message) || isBank(message.source) && !message.counterparty.trim()) return true;
  return routes.some((route) => route.known && (message.direction === "out" ? route.from : route.to) === message.source);
}

const open = (message: BankMessage) => message.channel === "shortcut" &&
  (message.kind === "payment" && message.status === "needs_label" && !message.transactionId || message.kind === "transfer_own" && message.status === "transfer");

export const LATE_MS = 24 * 3_600_000;
const withinLate = (a: BankMessage, b: BankMessage) => Math.abs(Date.parse(a.occurredAt) - Date.parse(b.occurredAt)) <= LATE_MS;

function sidesOfOne(outgoing: BankMessage, incoming: BankMessage, ownNames: string[], routes: ReadonlySet<string> = new Set()): boolean {
  if (outgoing.direction !== "out" || incoming.direction !== "in" || !pairable(outgoing, incoming) || !differentPlaces(outgoing, incoming)) return false;
  if (withinWindow(outgoing, incoming)) return positiveOwnTransferEvidence(outgoing, incoming, ownNames) || railBridge(outgoing, incoming) || routes.has(routeOf(outgoing, incoming) ?? "");
  return withinLate(outgoing, incoming) && positiveOwnTransferEvidence({ ...outgoing, kind: "payment" }, { ...incoming, kind: "payment" }, ownNames);
}

export function automationTransferPairs(fresh: BankMessage[], nearby: BankMessage[], ownNames: string[], logged: ReadonlySet<string> = new Set(), routes: ReadonlySet<string> = new Set()): AutomationPair[] {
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
  const joined = (side: BankMessage, other: BankMessage) => other.kind === "transfer_own" && pairable(side, other) && withinLate(side, other);
  return possible.filter(({ outgoing, incoming }) =>
    !pool.some((other) => other.id !== incoming.id && other.id !== outgoing.id && (sidesOfOne(outgoing, other, ownNames, routes) || outgoing.kind === "transfer_own" && joined(outgoing, other))) &&
    !pool.some((other) => other.id !== outgoing.id && other.id !== incoming.id && (sidesOfOne(other, incoming, ownNames, routes) || incoming.kind === "transfer_own" && joined(incoming, other))));
}

const NOT_A_PERSON = /\b(?:bank|wallet|momo|mtn|mobile|money|hubtel|absa|gcb|credit|inv|card|prepaid|visa|ltd|limited|ghana|merchant|pay|transfer|account)\b/i;

const looksLikePersonName = (name: string) => /^[A-Za-z][A-Za-z'-]+(?:\s+[A-Za-z][A-Za-z'-]+){1,4}$/.test(name) && !NOT_A_PERSON.test(name);

export function namesInPair(pair: AutomationPair): string[] {
  return [pair.outgoing.counterparty, pair.incoming.counterparty]
    .map((name) => name.trim().replace(/\s+/g, " "))
    .filter((name) => looksLikePersonName(name) && learnable(name) && classifyPayee(name).kind === "person")
    .map(titleCase);
}

export function movedBetween(outgoing: string, incoming: string): string {
  return outgoing === incoming ? `between your ${outgoing} accounts` : `from ${outgoing} to ${incoming}`;
}

export async function pairAutomationTransfers(bank: BankStore, ownerId: string, freshIds: string[], logged: ReadonlyMap<string, string> = new Map()): Promise<{ paired: Set<string>; released: string[] }> {
  const paired = new Set<string>(), released: string[] = [];
  if (!freshIds.length) return { paired, released };
  const fresh = (await Promise.all(freshIds.map((id) => bank.getMessage(ownerId, id)))).filter((row): row is BankMessage => row !== null);
  const times = fresh.map((row) => Date.parse(row.occurredAt)).filter(Number.isFinite);
  if (!times.length) return { paired, released };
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
    const route = routeOf(pair.outgoing, pair.incoming);
    if (route && !routes.has(route)) await bank.rememberRoute(ownerId, pair.outgoing.source, pair.incoming.source, "known");
  }
  return { paired, released };
}

export async function transferPartner(bank: BankStore, ownerId: string, side: BankMessage): Promise<BankMessage | null> {
  const at = Date.parse(side.occurredAt);
  const moved = (message: BankMessage) => (message.channel === "shortcut" || message.channel === "mac") && message.kind === "transfer_own" && message.status === "transfer";
  if (!moved(side) || !Number.isFinite(at)) return null;
  const nearby = await bank.listBetween(ownerId, new Date(at - LATE_MS).toISOString(), new Date(at + LATE_MS).toISOString());
  const apart = (message: BankMessage) => Math.abs(Date.parse(message.occurredAt) - at);
  return nearby.filter((other) => other.id !== side.id && moved(other) && pairable(side, other) && differentPlaces(side, other) && withinLate(side, other))
    .sort((a, b) => apart(a) - apart(b) || a.id.localeCompare(b.id))[0] ?? null;
}
