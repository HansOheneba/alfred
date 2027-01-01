import { sourceName } from "@/lib/bank/parse";
import type { BankMessage, BankStore } from "@/lib/bank/store";


export const SAME_PAYMENT_MS = 3 * 60_000;
export const FEE_MAX = 10;
export const LATE_TEXT_MS = 24 * 3_600_000;
export const HOLD_DAYS = 10;

const minor = (amount: string) => Math.round(Number(amount) * 100);

export function isBare(message: Pick<BankMessage, "counterparty" | "kind">): boolean {
  return !message.counterparty && (message.kind === "payment" || message.kind === "hold_settle");
}

export async function nearby(bank: BankStore, message: BankMessage): Promise<BankMessage[]> {
  const at = Date.parse(message.occurredAt);
  const around = await bank.listBetween(message.ownerId, new Date(at - SAME_PAYMENT_MS).toISOString(), new Date(at + SAME_PAYMENT_MS).toISOString());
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

function isShopReceipt(message: Pick<BankMessage, "readBy" | "source">): boolean {
  return message.readBy === "model" && !["momo", "gcb", "hubtel"].includes(message.source);
}

export async function billPayTwin(bank: BankStore, message: BankMessage): Promise<BankMessage | null> {
  const payment = isBillPay(message);
  if (!payment && !isShopReceipt(message)) return null;
  return twinOf(bank, message, (item) => (payment ? isShopReceipt(item) : isBillPay(item)));
}

export function otherText(message: BankMessage, around: BankMessage[]): BankMessage | null {
  const same = around.filter((item) => minor(item.amount) === minor(message.amount) && item.currency === message.currency);
  const bare = same.filter((item) => !item.counterparty);
  const named = same.filter((item) => item.counterparty && item.kind !== "hold_settle");
  const [partners, rivals] = message.counterparty ? [bare, named] : [named, bare];
  if (rivals.length >= partners.length) return null;
  const taken = new Set(rivals.map((item) => item.transactionId).filter(Boolean));
  const rank = (item: BankMessage) => item.status === message.status ? 0 : item.status === "needs_label" ? 1 : item.transactionId && taken.has(item.transactionId) ? 3 : 2;
  return [...partners].sort((left, right) => rank(left) - rank(right))[0];
}

export function feeFor(message: BankMessage, around: BankMessage[]): BankMessage | null {
  const fee = minor(message.amount);
  if (message.direction !== "out" || !isBare(message) || fee > FEE_MAX * 100) return null;
  return around.find((item) => minor(item.amount) >= fee * 5) ?? null;
}

export function feesAround(message: BankMessage, around: BankMessage[]): BankMessage[] {
  if (message.direction !== "out") return [];
  const amount = minor(message.amount);
  return around.filter(
    (item) =>
      isBare(item) &&
      (item.status === "needs_label" || item.status === "skipped" && !item.transactionId) &&
      minor(item.amount) <= FEE_MAX * 100 &&
      minor(item.amount) * 5 <= amount,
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
