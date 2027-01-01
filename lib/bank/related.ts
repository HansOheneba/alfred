import { parseBankText, sourceName } from "@/lib/bank/parse";
import type { BankMessage, BankStore } from "@/lib/bank/store";


export const SAME_PAYMENT_MS = 3 * 60_000;
export const SECOND_TEXT_MS = 15 * 60_000;
export const FEE_MAX = 10;
const BIG_FEE_MAX = 50;
export const LATE_TEXT_MS = 24 * 3_600_000;
export const HOLD_DAYS = 10;

const minor = (amount: string) => Math.round(Number(amount) * 100);

export function isBare(message: Pick<BankMessage, "counterparty" | "kind">): boolean {
  return !message.counterparty && (message.kind === "payment" || message.kind === "hold_settle");
}

const apart = (a: BankMessage, b: BankMessage) => Math.abs(Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
export const closeTo = (message: BankMessage) => (item: BankMessage) => apart(message, item) <= SAME_PAYMENT_MS;

export async function nearby(bank: BankStore, message: BankMessage): Promise<BankMessage[]> {
  const at = Date.parse(message.occurredAt);
  const around = await bank.listBetween(message.ownerId, new Date(at - SECOND_TEXT_MS).toISOString(), new Date(at + SECOND_TEXT_MS).toISOString());
  return around.filter((item) => item.id !== message.id && item.source === message.source && item.direction === message.direction);
}

export function isHubtelSendNotice(message: Pick<BankMessage, "source" | "direction" | "raw">): boolean {
  return message.source === "hubtel" && message.direction === "in" && /has sent you GHS/i.test(message.raw);
}

export function isCreditInv(message: Pick<BankMessage, "source" | "direction" | "counterparty">): boolean {
  return message.source === "momo" && message.direction === "in" && /^credit[.\s_-]*inv\.?$/i.test(message.counterparty.trim());
}

export async function hubtelSendTwin(bank: BankStore, message: BankMessage): Promise<BankMessage | null> {
  const notice = isHubtelSendNotice(message);
  if (!notice && !isCreditInv(message)) return null;
  return twinOf(bank, message, (item) => (notice ? isCreditInv(item) : isHubtelSendNotice(item)));
}

async function twinOf(bank: BankStore, message: BankMessage, fits: (item: BankMessage) => boolean): Promise<BankMessage | null> {
  const at = Date.parse(message.occurredAt);
  const around = await bank.listBetween(message.ownerId, new Date(at - LATE_TEXT_MS).toISOString(), new Date(at + LATE_TEXT_MS).toISOString());
  const same = around.filter((item) => item.id !== message.id && item.status !== "skipped" && item.currency === message.currency && minor(item.amount) === minor(message.amount) && fits(item));
  const close = same.filter((item) => Math.abs(Date.parse(item.occurredAt) - at) <= SAME_PAYMENT_MS);
  if (close.length) return close.length === 1 ? close[0] : null;
  const claimed = new Set(around.filter((item) => item.status === "matched" && item.transactionId).map((item) => item.transactionId));
  const late = same.filter((item) => item.status !== "matched" && (item.kind === "payment" || item.kind === "unknown") && !(item.transactionId && claimed.has(item.transactionId)));
  return late.length === 1 ? late[0] : null;
}

export function isBillPay(message: Pick<BankMessage, "source" | "direction" | "counterparty">): boolean {
  return message.source === "momo" && message.direction === "out" && /^bills[.\s_-]*inv\.?$/i.test(message.counterparty.trim());
}

const ACCOUNT_SOURCES = new Set(["momo", "gcb", "hubtel", "absa"]);
const accountProof = (message: Pick<BankMessage, "source" | "balance">) => ACCOUNT_SOURCES.has(message.source) ? 2 : message.balance !== null ? 1 : 0;
const letters = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, "");

function sharesName(payment: BankMessage, receipt: BankMessage): boolean {
  const payee = letters(payment.counterparty);
  const shop = [receipt.counterparty, receipt.source === "other" ? "" : receipt.source].map(letters).filter((name) => name.length >= 3);
  return payee.length >= 3 && shop.some((name) => payee.includes(name) || name.includes(payee));
}

export function receiptAndPayment(a: BankMessage, b: BankMessage): { receipt: BankMessage; payment: BankMessage } | null {
  if (a.source === b.source || a.direction !== b.direction || accountProof(a) === accountProof(b)) return null;
  const [receipt, payment] = accountProof(a) < accountProof(b) ? [a, b] : [b, a];
  return receipt.readBy === "model" && receipt.kind !== "loan_in" && payment.kind !== "loan_in" ? { receipt, payment } : null;
}

export async function receiptTwin(bank: BankStore, message: BankMessage): Promise<{ receipt: BankMessage; payment: BankMessage } | null> {
  const twin = await twinOf(bank, message, (item) => {
    const pair = receiptAndPayment(message, item);
    if (!pair) return false;
    if (isBillPay(pair.payment) || sharesName(pair.payment, pair.receipt)) return true;
    return !pair.payment.counterparty && accountProof(pair.receipt) === 0 && closeTo(message)(item);
  });
  return twin && receiptAndPayment(message, twin);
}

export const differentIds = (a: BankMessage, b: BankMessage) => a.source === b.source && Boolean(a.externalId && b.externalId) && a.externalId !== b.externalId;
export const differentBalances = (a: BankMessage, b: BankMessage) => a.source === b.source && a.balance !== null && b.balance !== null && a.balance !== b.balance;

const samePrincipal = (message: BankMessage) => (item: BankMessage) => minor(item.amount) === minor(message.amount) && item.currency === message.currency;

export function repeatedText(message: BankMessage, around: BankMessage[]): BankMessage | null {
  if (message.kind === "card_hold") return null;
  return around.filter(samePrincipal(message)).filter(closeTo(message)).find((item) => item.kind !== "card_hold" && !differentIds(item, message) &&
    (item.balance !== null && item.balance === message.balance || item.raw === message.raw)) ?? null;
}

function namesNobody(message: BankMessage): boolean {
  if (!message.counterparty) return true;
  if (message.readBy === "model") return false;
  const [parsed] = parseBankText(message.raw, { now: new Date(message.occurredAt), timeZone: "UTC", sender: message.source, loose: true });
  return parsed !== undefined && !parsed.counterparty;
}

export function otherText(message: BankMessage, around: BankMessage[]): BankMessage | null {
  const same = around.filter(samePrincipal(message)).filter((item) => closeTo(message)(item) || !differentBalances(item, message));
  const bare = same.filter(namesNobody);
  const named = same.filter((item) => !namesNobody(item) && item.kind !== "hold_settle");
  const [partners, rivals] = message.counterparty ? [bare, named] : [named, bare];
  if (rivals.length >= partners.length) return null;
  const taken = new Set(rivals.map((item) => item.transactionId).filter(Boolean));
  const rank = (item: BankMessage) => item.status === message.status ? 0 : item.status === "needs_label" ? 1 : item.transactionId && taken.has(item.transactionId) ? 3 : 2;
  return [...partners].sort((left, right) => rank(left) - rank(right) || apart(message, left) - apart(message, right))[0];
}

const feeSized = (fee: BankMessage, payment: BankMessage) => {
  const charge = minor(fee.amount), paid = minor(payment.amount);
  return charge <= FEE_MAX * 100 ? charge * 5 <= paid : charge <= BIG_FEE_MAX * 100 && charge * 100 <= paid;
};

export function feeFor(message: BankMessage, around: BankMessage[]): BankMessage | null {
  if (message.direction !== "out" || !isBare(message)) return null;
  return around.find((item) => feeSized(message, item)) ?? null;
}

export function feesAround(message: BankMessage, around: BankMessage[]): BankMessage[] {
  if (message.direction !== "out") return [];
  return around.filter(
    (item) =>
      isBare(item) &&
      (item.status === "needs_label" || item.status === "skipped" && !item.transactionId) &&
      feeSized(item, message),
  );
}

export function feeDescription(message: BankMessage, payment: BankMessage | null, titleCase: (value: string) => string): string {
  const bank = message.source === "other" ? "Bank" : sourceName(message.source);
  return `${bank} fee${payment?.counterparty ? ` · ${titleCase(payment.counterparty)}` : ""}`;
}

export async function holdFor(bank: BankStore, message: BankMessage): Promise<BankMessage | null> {
  if (message.direction !== "out" || !isBare(message)) return null;
  const at = Date.parse(message.occurredAt);
  const earlier = await bank.listBetween(message.ownerId, new Date(at - HOLD_DAYS * 86_400_000).toISOString(), message.occurredAt);
  const holds = earlier.filter((item) => item.kind === "card_hold" && item.source === message.source && minor(item.amount) === minor(message.amount));
  return holds.at(-1) ?? null;
}
