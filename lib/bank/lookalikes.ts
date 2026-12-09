import { formatAmount } from "@/lib/finance/money";
import type { FinanceStore } from "@/lib/finance/store";
import type { InlineButton } from "@/lib/telegram/client";
import { movedBetween, railNamed, routeOf } from "./automation-transfers";
import { isPayeeConfirmation } from "./parse";
import { placeName } from "./source-name";
import { pairable, sameMoney } from "./own-transfers";
import type { BankMessage, BankStore, TransferRoute } from "./store";

/**
 * A text the automation logged that may repeat an earlier one: the same payment
 * texted again hours later in other words, or the other side of a move between
 * the person's own money that the texts couldn't prove. Alfred asks rather than
 * guessing, so two real payments of the same amount are never merged.
 */
export type Lookalike = { late: BankMessage; earlier: BankMessage[] };

const DAY_MS = 24 * 3_600_000;
const MAX_CHOICES = 3;

const counted = (message: BankMessage) => ["payment", "unknown"].includes(message.kind) && ["recorded", "matched"].includes(message.status) && Boolean(message.transactionId);
const isTransfer = (message: BankMessage) => message.kind === "transfer_own" && message.status === "transfer";
const at = (message: BankMessage) => Date.parse(message.occurredAt);
/** Arrived first: by the time it moved, then by id so two texts never each come first. */
const before = (a: BankMessage, b: BankMessage) => at(a) < at(b) || at(a) === at(b) && a.id < b.id;

/** A transfer text with no other side among these texts. */
const alone = (message: BankMessage, around: BankMessage[]) =>
  !around.some((other) => other.id !== message.id && isTransfer(other) && pairable(message, other) && Math.abs(at(other) - at(message)) <= DAY_MS);

const letters = (name: string) => RAIL.test(name) ? "" : name.toLowerCase().replace(/[^a-z]+/g, "");
/** Two texts of one payment name the same person or place, when both name one: "AKUA SAMPLE" and "233240000999 AKUA SAMPLE". */
function samePlace(a: BankMessage, b: BankMessage): boolean {
  const left = letters(a.counterparty), right = letters(b.counterparty);
  return !left || !right || left.includes(right) || right.includes(left);
}

/** Two debits from two of the person's own accounts are two movements. Only a text that names no account (a payee's own confirmation) can retell one of them. */
const differentAccounts = (a: BankMessage, b: BankMessage) => a.source !== b.source && a.source !== "other" && b.source !== "other";
const differentIds = (a: BankMessage, b: BankMessage) => a.source === b.source && Boolean(a.externalId && b.externalId) && a.externalId !== b.externalId;
/** Two texts from one place that report different balances after the money moved are two movements, not one told twice. */
const differentBalances = (a: BankMessage, b: BankMessage) => a.source === b.source && a.balance !== null && b.balance !== null && a.balance !== b.balance;

/** A route the person said No to twice, and never said Yes to: Alfred stops asking about it. */
const turnedDown = (outgoing: BankMessage, incoming: BankMessage, routes: TransferRoute[]) =>
  routes.some((route) => route.from === outgoing.source && route.to === incoming.source && !route.known && route.declines >= 2);

function looksLike(late: BankMessage, earlier: BankMessage, around: BankMessage[], routes: TransferRoute[] = []): boolean {
  // A text already matched to the other's entry is the same payment, joined, not a lookalike.
  if ((late.status === "matched" || earlier.status === "matched") && late.transactionId && late.transactionId === earlier.transactionId) return false;
  if (earlier.id === late.id || earlier.channel !== "shortcut" || !before(earlier, late) || at(late) - at(earlier) > DAY_MS) return false;
  // The same payment texted twice. Two texts from one provider with different transaction IDs are two payments.
  if (earlier.direction === late.direction) return sameMoney(earlier, late) && samePlace(earlier, late) && !differentAccounts(earlier, late) && !differentIds(earlier, late) && !differentBalances(earlier, late) && (counted(earlier) || isTransfer(earlier));
  // Both sides of one move: at least one of them is still counted as money in or out.
  if (!pairable(earlier, late) || !(counted(earlier) || isTransfer(earlier) && alone(earlier, around))) return false;
  if (late.direction === "out" ? turnedDown(late, earlier, routes) : turnedDown(earlier, late, routes)) return false;
  return counted(late) || counted(earlier);
}

/** Earlier texts this one may repeat, closest first, or null when there is nothing to ask. */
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

/** "the GH₵10.00 to Akua Sample", "the GH₵1.00 into MoMo". */
function described(message: BankMessage): string {
  const amount = formatAmount(message.amount, message.currency);
  const name = message.counterparty.replace(/[\u0000-\u001f\u007f\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const place = placeName(message.source, message.counterparty);
  if (message.source === "other" && !isPayeeConfirmation(message.raw) || RAIL.test(name)) return `${amount} ${message.direction === "in" ? "into" : "out of"} ${place}`;
  return `${amount} ${message.direction === "in" ? "from" : "to"} ${name}`;
}

/** "at 9:14 am", "yesterday at 9:14 pm" or "on Tuesday at 9:14 am", as the person's clock reads it. */
function when(message: BankMessage, late: BankMessage, timeZone: string): string {
  const day = (value: number) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(at(message)).replace(/\s/g, " ");
  if (day(at(message)) === day(at(late))) return `at ${time}`;
  if (day(at(message)) === day(at(late) - DAY_MS)) return `yesterday at ${time}`;
  return `on ${new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long" }).format(at(message))} at ${time}`;
}

/** A tap that answers: "d:<late>:<earlier>", "d:<late>:-" for a separate payment or No, "d:<late>:+" for Yes, I moved it about a text alone. */
const CHOICE = /^d:([0-9a-f-]{36}):([0-9a-f-]{36}|-|\+)$/;
export const ALONE = "+";
export const sameAsChoice = (lateId: string, earlierId: string | null) => `d:${lateId}:${earlierId ?? "-"}`;
export function parseSameAsChoice(choice: string): { lateId: string; earlierId: string | null } | null {
  const match = CHOICE.exec(choice);
  return match ? { lateId: match[1], earlierId: match[2] === "-" ? null : match[2] } : null;
}

/** Every question starts this way, so Chat can tell it apart without a read. */
export const asksSameAs = (body: string) => /\b(?:Is this (?:the same payment as|the other side of|one of these)|Did you move|Where did the)\b/.test(body);

/**
 * Money that came in or went out through a bank, wallet or payment rail, with
 * nothing to show it was the person's own: "Credit.Inv" is how MoMo names money
 * that came through Hubtel or a bank, from them or from someone else. Alfred
 * logged it as money in or out and asks once whether they moved it.
 */
export async function findAloneTransfer(bank: BankStore, ownerId: string, messageId: string): Promise<BankMessage | null> {
  const message = await bank.getMessage(ownerId, messageId);
  if (!message || message.ownerId !== ownerId || message.channel !== "shortcut" || message.kind !== "payment" || !counted(message) || !railNamed(message)) return null;
  // Out of a wallet to the same wallet's name ("Hubtel wallet") says nothing about where it went.
  if (message.direction === "out" && !/\bbank\b/i.test(message.counterparty)) return null;
  return message;
}

/** "Where did the GH₵1.00 in your MoMo come from?", "Where did the GH₵50.00 from your MoMo go?" */
function aloneQuestion(message: BankMessage): { text: string; buttons: InlineButton[][] } {
  const amount = formatAmount(message.amount, message.currency);
  const place = placeName(message.source);
  const text = message.direction === "in" ? `Where did the ${amount} in your ${place} come from?` : `Where did the ${amount} from your ${place} go?`;
  return { text, buttons: [[{ text: `It's money ${message.direction}`, callbackData: sameAsChoice(message.id, null) }, { text: "Between my accounts", callbackData: `d:${message.id}:${ALONE}` }]] };
}

/** The question to ask about an automation text that may be the other side of a move or a repeat, if any. */
export async function transferQuestionFor(bank: BankStore, ownerId: string, messageId: string, timeZone: string): Promise<{ text: string; buttons: InlineButton[][] } | null> {
  const lookalike = await findLookalike(bank, ownerId, messageId);
  if (lookalike) return lookalikeQuestion(lookalike, timeZone);
  const alone = await findAloneTransfer(bank, ownerId, messageId);
  return alone ? aloneQuestion(alone) : null;
}

export function lookalikeQuestion({ late, earlier }: Lookalike, timeZone: string): { text: string; buttons: InlineButton[][] } {
  const separate = { text: "Separate payment", callbackData: sameAsChoice(late.id, null) };
  if (earlier.length === 1) {
    const [only] = earlier;
    if (only.direction !== late.direction) {
      // Asked the way the person thinks of it: did they move their own money from one place to the other.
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

/**
 * Settles the answer. The same payment twice: the late text stops counting.
 * Both sides of one move: both become the person's own money, and neither
 * counts as spending or income. A separate payment changes nothing. Returns
 * Alfred's reply and whether anything that counts changed.
 */
export async function answerLookalike(bank: BankStore, ledger: FinanceStore, ownerId: string, lateId: string, earlierId: string | null): Promise<{ text: string; changed: boolean }> {
  const drop = async (message: BankMessage, ...ids: (string | null)[]) => {
    for (const id of ids) if (id) await ledger.updateTransaction(ownerId, id, { status: "deleted" });
    return message;
  };
  const open = await findLookalike(bank, ownerId, lateId);
  if (!open) {
    // About a text alone: Yes makes it the person's own money; No leaves it as it was logged.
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
    // No to "Did you move…?": counted against the route, so Alfred stops asking after the second No.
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
    // Only an entry the automation logged goes; one the person told Alfred by hand is theirs and stays.
    await drop(side, side.status === "matched" ? null : side.transactionId);
    await bank.updateMessage(ownerId, side.id, { kind: "transfer_own", status: "transfer", transactionId: null });
  }
  const [outgoing, incoming] = late.direction === "out" ? [late, earlier] : [earlier, late];
  // Yes teaches the route: the next move along it joins without asking.
  if (routeOf(outgoing, incoming)) await bank.rememberRoute(ownerId, outgoing.source, incoming.source, "known");
  const between = movedBetween(placeName(outgoing.source, outgoing.counterparty), placeName(incoming.source, incoming.counterparty));
  return { text: `Got it. Moved ${formatAmount(incoming.amount, incoming.currency)} ${between} · Transfer between your accounts.`, changed: true };
}
