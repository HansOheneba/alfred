import { formatAmount } from "@/lib/finance/money";
import type { FinanceStore } from "@/lib/finance/store";
import type { InlineButton } from "@/lib/telegram/client";
import { movedBetween, placeName } from "./automation-transfers";
import { pairable, sameMoney } from "./own-transfers";
import type { BankMessage, BankStore } from "./store";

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

const differentIds = (a: BankMessage, b: BankMessage) => a.source === b.source && Boolean(a.externalId && b.externalId) && a.externalId !== b.externalId;

function looksLike(late: BankMessage, earlier: BankMessage, around: BankMessage[]): boolean {
  if (earlier.id === late.id || earlier.channel !== "shortcut" || !before(earlier, late) || at(late) - at(earlier) > DAY_MS) return false;
  // The same payment texted twice. Two texts from one provider with different transaction IDs are two payments.
  if (earlier.direction === late.direction) return sameMoney(earlier, late) && samePlace(earlier, late) && !differentIds(earlier, late) && (counted(earlier) || isTransfer(earlier));
  // Both sides of one move: at least one of them is still counted as money in or out.
  if (!pairable(earlier, late) || !(counted(earlier) || isTransfer(earlier) && alone(earlier, around))) return false;
  return counted(late) || counted(earlier);
}

/** Earlier texts this one may repeat, closest first, or null when there is nothing to ask. */
export async function findLookalike(bank: BankStore, ownerId: string, messageId: string): Promise<Lookalike | null> {
  const late = await bank.getMessage(ownerId, messageId);
  if (!late || late.ownerId !== ownerId || late.channel !== "shortcut" || !Number.isFinite(at(late))) return null;
  const around = await bank.listBetween(ownerId, new Date(at(late) - 2 * DAY_MS).toISOString(), new Date(at(late) + DAY_MS).toISOString());
  if (!(counted(late) || isTransfer(late) && alone(late, around))) return null;
  const earlier = around.filter((message) => looksLike(late, message, around)).sort((a, b) => at(b) - at(a));
  return earlier.length && earlier.length <= MAX_CHOICES ? { late, earlier } : null;
}

const RAIL = /credit[.\s_-]*inv|^\s*$/i;

/** "the GH₵10.00 to Akua Sample", "the GH₵1.00 into MoMo". */
function described(message: BankMessage): string {
  const amount = formatAmount(message.amount, message.currency);
  const name = message.counterparty.replace(/[\u0000-\u001f\u007f\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const place = placeName(message.source, message.counterparty);
  if (message.source === "other" || RAIL.test(name)) return `${amount} ${message.direction === "in" ? "into" : "out of"} ${place}`;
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

/** A tap that answers: "d:<late>:<earlier>", or "d:<late>:-" for a separate payment. */
const CHOICE = /^d:([0-9a-f-]{36}):([0-9a-f-]{36}|-)$/;
export const sameAsChoice = (lateId: string, earlierId: string | null) => `d:${lateId}:${earlierId ?? "-"}`;
export function parseSameAsChoice(choice: string): { lateId: string; earlierId: string | null } | null {
  const match = CHOICE.exec(choice);
  return match ? { lateId: match[1], earlierId: match[2] === "-" ? null : match[2] } : null;
}

/** Every question starts this way, so Chat can tell it apart without a read. */
export const asksSameAs = (body: string) => /\bIs this (?:the same payment as|the other side of|one of these)\b/.test(body);

export function lookalikeQuestion({ late, earlier }: Lookalike, timeZone: string): { text: string; buttons: InlineButton[][] } {
  const separate = { text: "Separate payment", callbackData: sameAsChoice(late.id, null) };
  if (earlier.length === 1) {
    const [only] = earlier;
    if (only.direction !== late.direction) {
      // A yes-or-no question gets yes-or-no answers: one transfer between their accounts, or two payments.
      return { text: `Is this the other side of the ${described(only)} ${when(only, late, timeZone)}?`,
        buttons: [[{ text: "Yes, one transfer", callbackData: sameAsChoice(late.id, only.id) }, { ...separate, text: "No, two payments" }]] };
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
  const open = await findLookalike(bank, ownerId, lateId);
  const earlier = earlierId ? open?.earlier.find((item) => item.id === earlierId) : undefined;
  if (!open || earlierId && !earlier) return { text: "That question is closed. Nothing was changed.", changed: false };
  if (!earlier) return { text: "Okay, both stay as separate payments.", changed: false };
  const { late } = open;
  const drop = async (message: BankMessage, ...ids: (string | null)[]) => {
    for (const id of ids) if (id) await ledger.updateTransaction(ownerId, id, { status: "deleted" });
    return message;
  };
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
  const between = movedBetween(placeName(outgoing.source, outgoing.counterparty), placeName(incoming.source, incoming.counterparty));
  return { text: `Got it. Moved ${formatAmount(incoming.amount, incoming.currency)} ${between} · Transfer between your accounts.`, changed: true };
}
