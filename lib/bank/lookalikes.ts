import { formatAmount } from "@/lib/finance/money";
import type { FinanceStore } from "@/lib/finance/store";
import type { InlineButton } from "@/lib/telegram/client";
import { movedBetween, railNamed, routeOf } from "./automation-transfers";
import { isPayeeConfirmation } from "./parse";
import { closeTo, differentBalances, differentIds, receiptAndPayment } from "./related";
import { placeName } from "./source-name";
import { pairable, sameMoney } from "./own-transfers";
import type { BankMessage, BankStore, TransferRoute } from "./store";

export type Lookalike = { late: BankMessage; earlier: BankMessage[] };

const DAY_MS = 24 * 3_600_000;
const RECEIPT_MS = 3_600_000;
const MAX_CHOICES = 3;

const counted = (message: BankMessage) => ["payment", "unknown"].includes(message.kind) && ["recorded", "matched", "needs_label"].includes(message.status) && Boolean(message.transactionId);
const isTransfer = (message: BankMessage) => message.kind === "transfer_own" && message.status === "transfer";
const at = (message: BankMessage) => Date.parse(message.occurredAt);
const before = (a: BankMessage, b: BankMessage) => at(a) < at(b) || at(a) === at(b) && a.id < b.id;

const alone = (message: BankMessage, around: BankMessage[]) =>
  !around.some((other) => other.id !== message.id && isTransfer(other) && pairable(message, other) && Math.abs(at(other) - at(message)) <= DAY_MS);

const letters = (name: string) => RAIL.test(name) ? "" : name.toLowerCase().replace(/[^a-z]+/g, "");
function samePlace(a: BankMessage, b: BankMessage): boolean {
  const left = letters(a.counterparty), right = letters(b.counterparty);
  return !left || !right || left.includes(right) || right.includes(left);
}

const differentAccounts = (a: BankMessage, b: BankMessage) => a.source !== b.source && a.source !== "other" && b.source !== "other";
const turnedDown = (outgoing: BankMessage, incoming: BankMessage, routes: TransferRoute[]) =>
  routes.some((route) => route.from === outgoing.source && route.to === incoming.source && !route.known && route.declines >= 2);

function onePlace(earlier: BankMessage, late: BankMessage): boolean {
  if (differentAccounts(earlier, late)) return receiptAndPayment(earlier, late) !== null && at(late) - at(earlier) <= RECEIPT_MS;
  return samePlace(earlier, late) || earlier.source === late.source && closeTo(late)(earlier);
}

function looksLike(late: BankMessage, earlier: BankMessage, around: BankMessage[], routes: TransferRoute[] = []): boolean {
  if ((late.status === "matched" || earlier.status === "matched") && late.transactionId && late.transactionId === earlier.transactionId) return false;
  if (earlier.id === late.id || earlier.channel !== "shortcut" || !before(earlier, late) || at(late) - at(earlier) > DAY_MS) return false;
  if (earlier.direction === late.direction) return sameMoney(earlier, late) && onePlace(earlier, late) && !differentIds(earlier, late) && !differentBalances(earlier, late) && (counted(earlier) || isTransfer(earlier));
  if (!pairable(earlier, late) || !(counted(earlier) || isTransfer(earlier) && alone(earlier, around))) return false;
  if (late.direction === "out" ? turnedDown(late, earlier, routes) : turnedDown(earlier, late, routes)) return false;
  return counted(late) || counted(earlier);
}

export async function findLookalike(bank: BankStore, ownerId: string, messageId: string): Promise<Lookalike | null> {
  const late = await bank.getMessage(ownerId, messageId);
  if (!late || late.ownerId !== ownerId || late.channel !== "shortcut" || !Number.isFinite(at(late))) return null;
  const around = await bank.listBetween(ownerId, new Date(at(late) - 2 * DAY_MS).toISOString(), new Date(at(late) + DAY_MS).toISOString());
  if (!(counted(late) || isTransfer(late) && alone(late, around))) return null;
  const routes = await bank.routes(ownerId);
  const earlier = around.filter((message) => looksLike(late, message, around, routes)).sort((a, b) => at(b) - at(a));
  return earlier.length && earlier.length <= MAX_CHOICES ? { late, earlier } : null;
}

const RAIL = /credit[.\s_-]*inv|^\s*$/i;

function described(message: BankMessage): string {
  const amount = formatAmount(message.amount, message.currency);
  const name = message.counterparty.replace(/[\u0000-\u001f\u007f\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const place = placeName(message.source, message.counterparty);
  if (message.source === "other" && !isPayeeConfirmation(message.raw) || RAIL.test(name)) return `${amount} ${message.direction === "in" ? "into" : "out of"} ${place}`;
  return `${amount} ${message.direction === "in" ? "from" : "to"} ${name}`;
}

function when(message: BankMessage, late: BankMessage, timeZone: string): string {
  const day = (value: number) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(at(message)).replace(/\s/g, " ");
  if (day(at(message)) === day(at(late))) return `at ${time}`;
  if (day(at(message)) === day(at(late) - DAY_MS)) return `yesterday at ${time}`;
  return `on ${new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long" }).format(at(message))} at ${time}`;
}

const CHOICE = /^d:([0-9a-f-]{36}):([0-9a-f-]{36}|-|\+)$/;
export const ALONE = "+";
export const sameAsChoice = (lateId: string, earlierId: string | null) => `d:${lateId}:${earlierId ?? "-"}`;
export function parseSameAsChoice(choice: string): { lateId: string; earlierId: string | null } | null {
  const match = CHOICE.exec(choice);
  return match ? { lateId: match[1], earlierId: match[2] === "-" ? null : match[2] } : null;
}

export const asksSameAs = (body: string) => /\b(?:Is this (?:the same payment as|the other side of|one of these)|Did you move|Where did the)\b/.test(body);

export async function findAloneTransfer(bank: BankStore, ownerId: string, messageId: string): Promise<BankMessage | null> {
  const message = await bank.getMessage(ownerId, messageId);
  if (!message || message.ownerId !== ownerId || message.channel !== "shortcut" || message.kind !== "payment" || !counted(message) || !railNamed(message)) return null;
  if (message.direction === "out" && !/\bbank\b/i.test(message.counterparty)) return null;
  return message;
}

export async function transferQuestionFor(bank: BankStore, ownerId: string, messageId: string, timeZone: string): Promise<{ text: string; buttons: InlineButton[][] } | null> {
  const lookalike = await findLookalike(bank, ownerId, messageId);
  return lookalike ? lookalikeQuestion(lookalike, timeZone) : null;
}

export function lookalikeQuestion({ late, earlier }: Lookalike, timeZone: string): { text: string; buttons: InlineButton[][] } {
  const separate = { text: "Separate payment", callbackData: sameAsChoice(late.id, null) };
  if (earlier.length === 1) {
    const [only] = earlier;
    if (only.direction !== late.direction) {
      const [outgoing, incoming] = late.direction === "out" ? [late, only] : [only, late];
      const amount = formatAmount(incoming.amount, incoming.currency);
      return { text: `Did you move ${amount} from ${placeName(outgoing.source, outgoing.counterparty)} to your ${placeName(incoming.source, incoming.counterparty)}?`,
        buttons: [[{ text: "Yes, I moved it", callbackData: sameAsChoice(late.id, only.id) }, { ...separate, text: "No" }]] };
    }
    return { text: `Is this the same payment as the ${described(only)} ${when(only, late, timeZone)}?`, buttons: [[{ text: "Same one", callbackData: sameAsChoice(late.id, only.id) }, separate]] };
  }
  return {
    text: "Is this one of these earlier payments?",
    buttons: [...earlier.map((item) => [{ text: `${described(item)} ${when(item, late, timeZone)}`.replace(/^./, (first) => first.toUpperCase()), callbackData: sameAsChoice(late.id, item.id) }]), [separate]],
  };
}

export async function answerLookalike(bank: BankStore, ledger: FinanceStore, ownerId: string, lateId: string, earlierId: string | null): Promise<{ text: string; changed: boolean }> {
  const drop = async (message: BankMessage, ...ids: (string | null)[]) => {
    for (const id of ids) if (id) await ledger.updateTransaction(ownerId, id, { status: "deleted" });
    return message;
  };
  const open = await findLookalike(bank, ownerId, lateId);
  if (!open) {
    const alone = await findAloneTransfer(bank, ownerId, lateId);
    if (!alone || earlierId && earlierId !== ALONE) return { text: "That question is closed. Nothing was changed.", changed: false };
    if (!earlierId) return { text: `Okay, it stays as money ${alone.direction === "in" ? "in" : "out"}.`, changed: false };
    await drop(alone, alone.transactionId);
    await bank.updateMessage(ownerId, alone.id, { kind: "transfer_own", status: "transfer", transactionId: null });
    return { text: `Got it. ${formatAmount(alone.amount, alone.currency)} · Transfer between your accounts.`, changed: true };
  }
  const earlier = earlierId ? open.earlier.find((item) => item.id === earlierId) : undefined;
  if (earlierId && !earlier) return { text: "That question is closed. Nothing was changed.", changed: false };
  if (!earlier) {
    const [only] = open.earlier;
    if (open.earlier.length === 1 && only.direction !== open.late.direction) {
      const [outgoing, incoming] = open.late.direction === "out" ? [open.late, only] : [only, open.late];
      const route = routeOf(outgoing, incoming);
      if (route) await bank.rememberRoute(ownerId, outgoing.source, incoming.source, "declined");
      return { text: "Okay, they stay as two separate payments.", changed: false };
    }
    return { text: "Okay, both stay as separate payments.", changed: false };
  }
  const { late } = open;
  if (earlier.direction === late.direction) {
    await drop(late, late.transactionId, late.feeTransactionId);
    await bank.updateMessage(ownerId, late.id, { status: "skipped", transactionId: null, feeTransactionId: null });
    return { text: `Got it. The ${formatAmount(late.amount, late.currency)} is only counted once.`, changed: true };
  }
  for (const side of [late, earlier]) {
    await drop(side, side.status === "matched" ? null : side.transactionId);
    await bank.updateMessage(ownerId, side.id, { kind: "transfer_own", status: "transfer", transactionId: null });
  }
  const [outgoing, incoming] = late.direction === "out" ? [late, earlier] : [earlier, late];
  if (routeOf(outgoing, incoming)) await bank.rememberRoute(ownerId, outgoing.source, incoming.source, "known");
  const between = movedBetween(placeName(outgoing.source, outgoing.counterparty), placeName(incoming.source, incoming.counterparty));
  return { text: `Got it. Moved ${formatAmount(incoming.amount, incoming.currency)} ${between} · Transfer between your accounts.`, changed: true };
}
