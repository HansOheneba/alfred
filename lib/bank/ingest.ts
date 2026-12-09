import { accountOf, isDeclined, isOwnName, isWaitingPayout, isPayeeConfirmation, namedAccountSuffixes, paidVia, ownBalancePaidOut, withdrawsOwnBalance, parseBankText, payeeKey, purposeOf, sourceName, statesTime, withoutRecipient, type ParsedBankMessage } from "@/lib/bank/parse";
import { classifyPayee } from "@/lib/bank/payees";
import { UNKNOWN_ACCOUNT } from "@/lib/bank/source-name";
import { looksLikeMoney, type UnknownTextReader } from "@/lib/bank/read-unknown";
import { bareTwin, billPayTwin, feeDescription, feeFor, feesAround, holdFor, hubtelSendTwin, isBare, isBillPay, isHubtelSendNotice, namedTwin, nearby } from "@/lib/bank/related";
import type { BankMessage, BankStore, LabelChange, NewBankMessage, TransferRoute } from "@/lib/bank/store";
import { automationTransferPairs, knownRoutes, LATE_MS, mightBeTransferSide } from "@/lib/bank/automation-transfers";
import type { UserProfile } from "@/lib/config";
import type { BankAccess } from "@/lib/finance/action-router";
import { normalizeCategory, readCategories } from "@/lib/finance/categories";
import { addDays, formatDisplayDate, zonedYmd } from "@/lib/finance/dates";
import type { NotebookStore } from "@/lib/notebook/store";
import type { PeopleStore } from "@/lib/people/store";
import { findPerson, owedBy, oweTo, personKey, type LoanStore } from "@/lib/finance/loans";
import { canonicalizeAmount, formatAmount, toMinor } from "@/lib/finance/money";
import type { FinanceStore } from "@/lib/finance/store";
import { PAYMENT_NOTICE_STAYS_PENDING } from "./notice-policy";

export type IngestDeps = {
  bank: BankStore;
  ledger: FinanceStore;
  now: Date;
  createId: () => string;
  /** Money lent out. Without it, lending labels aren't offered. */
  loans?: LoanStore;
  /** What the person told Alfred about people, mentioned when asking about their payments. */
  people?: PeopleStore | null;
  /** Reads texts from banks Alfred has no rules for. Without it, those texts are left out. */
  readUnknown?: UnknownTextReader | null;
  /** Web chat: whether "Always for …" was on. An answer files once unless it was; unset keeps learning from answers. */
  remember?: boolean;
};

export type IngestOutcome = {
  message: BankMessage;
  outcome: "matched" | "recorded" | "needs_label" | "transfer" | "loan" | "skipped" | "invested";
  /** The category it was filed under, or for money into an investment, the investment's name. */
  category?: string;
  /** Filed as someone's share of a bill, lowering `category`'s spending. */
  chipIn?: boolean;
  /** Money back for an earlier payment: lowers that payment's category, or counts as Refund income. */
  refund?: boolean;
  feeRecorded: boolean;
};
export type PreparedBankText = { parsed: ParsedBankMessage[]; readBy: BankMessage["readBy"] };
/** How long the same wording with no ID counts as the same text arriving twice. */
export const REPEAT_WINDOW_MS = 10 * 60_000;

type IngestOptions = { channel: BankMessage["channel"]; sender?: string | null; receivedAt?: Date };

/** Choices offered when Alfred asks what a payment was, in button order. */
export const OUT_CHOICES = ["Food", "Transport", "People", "Personal", "Utilities", "Social", "Subscriptions", "Misc"] as const;
export const IN_CHOICES = ["Salary", "Business", "Gift", "Refund", "Other"] as const;
/** Income buttons, in order. Business is left off; its place in IN_CHOICES keeps buttons already sent meaning what they said. */
export const IN_BUTTONS: readonly (typeof IN_CHOICES)[number][] = ["Salary", "Gift", "Refund", "Other"];

/** Card messages name no payee, so there's nothing to learn from them. */
export function learnable(counterparty: string): boolean {
  // A channel like TELECEL PUSH reaches a different person each time, so filing it by name would be wrong.
  return Boolean(counterparty) && !/^gcb prepaid card/i.test(counterparty) && classifyPayee(counterparty).kind !== "channel";
}

/**
 * True when a sender shares the person's first name, e.g. HANS OHENEBA… for Hans.
 * Used only to ask the right question; it never files anything on its own.
 */
export function looksLikeOwner(counterparty: string, preferredName: string): boolean {
  const first = preferredName.trim().split(/\s+/)[0]?.toLowerCase();
  return Boolean(first && first.length > 1 && counterparty.trim().toLowerCase().split(/\s+/)[0] === first);
}

/** How many of a bank's texts, read by the model, the person must confirm before Alfred files that bank's payments on its own. */
export const TRUSTED_AFTER = 3;

/** Statuses that mean the person settled a payment themselves, confirming Alfred read it right. */
const CONFIRMED = new Set(["recorded", "matched", "transfer", "lent", "repaid", "borrowed", "paid_back"]);

/** True once enough of a bank's model-read texts have been confirmed by the person. */
async function trustsReading(bank: BankStore, ownerId: string, source: string): Promise<boolean> {
  const confirmed = (await bank.listMessages(ownerId)).filter((item) => item.source === source && item.readBy === "model" && CONFIRMED.has(item.status));
  return confirmed.length >= TRUSTED_AFTER;
}

/** Labels too vague to teach Alfred anything about a payee. */
const VAGUE = new Set(["Other", "Misc"]);

export function titleCase(value: string): string {
  return value.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/** What a Hubtel wallet text says the money was, like "Payroll withdrawal payout", when it says. */
function hubtelReference(raw: string): string {
  const reference = raw.match(/Reference:\s*([^]*?)\s*(?:\.\s*Transaction ID|Transaction ID|\.?\s*$)/i)?.[1]?.trim() ?? "";
  return /^(?:other)?$/i.test(reference) ? "" : reference.charAt(0).toUpperCase() + reference.slice(1, 80);
}

function describe(message: Pick<BankMessage, "counterparty" | "direction" | "source" | "raw">): string {
  // The wallet's own deposit and withdrawal texts name the wallet, not who paid: never "From Hubtel Wallet".
  if (message.source === "hubtel" && /^hubtel wallet$/i.test(message.counterparty.trim())) {
    return hubtelReference(message.raw) || (message.direction === "out" ? "Out of Hubtel" : "Into Hubtel");
  }
  if (!message.counterparty) return message.direction === "out" ? "Payment" : "Money received";
  const payee = classifyPayee(message.counterparty);
  if (payee.kind === "channel") return message.direction === "out" ? `Sent to ${payee.channel}` : `From ${payee.channel}`;
  if (payee.kind === "merchant" && payee.label) return payee.label;
  if (message.source === "gcb") return message.direction === "out" ? "GCB card payment" : "GCB card top-up";
  if (!message.counterparty) return message.direction === "out" ? `${sourceName(message.source)} payment` : `Into ${sourceName(message.source)}`;
  return message.direction === "out" ? `Payment to ${titleCase(message.counterparty)}` : `From ${titleCase(message.counterparty)}`;
}

function paymentMethod(message: Pick<BankMessage, "source">): string {
  return message.source === "other" ? UNKNOWN_ACCOUNT : sourceName(message.source);
}

async function record(
  deps: IngestDeps,
  profile: UserProfile,
  message: BankMessage,
  input: { type: "income" | "expense"; amount: string; category: string; description: string; suffix?: string; date?: string; notes?: string },
): Promise<string> {
  const id = deps.createId();
  const timestamp = deps.now.toISOString();
  // A payee's confirmation the bank's own text already joined while it waited: the entry is paid from that account.
  const joined = input.suffix === undefined && isPayeeConfirmation(message.raw) ? await joinedDebit(deps, profile, message) : null;
  await deps.ledger.appendTransaction({
    transactionId: id,
    createdAt: timestamp,
    transactionDate: input.date ?? zonedYmd(new Date(message.occurredAt), profile.timezone),
    userId: profile.profileId,
    type: input.type,
    amount: input.amount,
    currency: message.currency,
    category: input.category,
    description: input.description.slice(0, 200),
    paymentMethod: joined ? sourceName(joined.source) : paymentMethod(message),
    notes: input.notes ?? "",
    status: "active",
    updatedAt: timestamp,
    sourceUpdateId: `bank:${message.id}${input.suffix ?? ""}`,
  });
  if (joined) await deps.bank.updateMessage(profile.profileId, joined.id, { transactionId: id });
  return id;
}

/** The bank's debit joined to a payee's confirmation before either was filed: the one text matched to it with no entry yet. */
async function joinedDebit(deps: IngestDeps, profile: UserProfile, confirmation: BankMessage): Promise<BankMessage | null> {
  const at = Date.parse(confirmation.occurredAt);
  const around = await deps.bank.listBetween(profile.profileId, new Date(at - PAYEE_JOIN_MS).toISOString(), new Date(at + PAYEE_JOIN_MS).toISOString());
  const debits = around.filter((item) => item.id !== confirmation.id && item.status === "matched" && !item.transactionId && item.direction === "out" &&
    item.source !== "other" && !isPayeeConfirmation(item.raw) && item.currency === confirmation.currency && Number(item.amount) === Number(confirmation.amount));
  return debits.length === 1 ? debits[0] : null;
}

/** How long before the money moved someone may tell Alfred about it: as they pay, not a day ahead. */
const TOLD_AHEAD_MS = 3 * 3_600_000;

/**
 * A transaction the person already told Alfred about by hand, on the same or neighbouring day,
 * and no earlier than just before the money moved: an entry told the day before is a different payment.
 */
async function findManualMatch(deps: IngestDeps, profile: UserProfile, message: BankMessage): Promise<string | null> {
  const moved = Date.parse(message.occurredAt);
  const day = zonedYmd(new Date(message.occurredAt), profile.timezone);
  const window = new Set([addDays(day, -1), day, addDays(day, 1)]);
  const linked = await deps.bank.linkedTransactionIds(profile.profileId);
  const type = message.direction === "out" ? "expense" : "income";
  const match = (await deps.ledger.listTransactions(profile.profileId)).find(
    (item) =>
      item.status === "active" &&
      item.type === type &&
      item.currency === message.currency &&
      Number(item.amount) === Number(message.amount) &&
      window.has(item.transactionDate) &&
      !(Date.parse(item.createdAt) < moved - TOLD_AHEAD_MS) &&
      !item.sourceUpdateId.startsWith("bank:") &&
      !linked.has(item.transactionId),
  );
  return match?.transactionId ?? null;
}

function classify(parsed: ParsedBankMessage, names: string[]) {
  if (isOwnName(`${parsed.counterparty} ${withoutRecipient(parsed.reference)}`, names)) return { kind: "transfer_own", status: "transfer" } as const;
  // Money a provider holds for the person (a prepaid meter balance, a wallet), sent back to their own account.
  if (parsed.direction === "out" && withdrawsOwnBalance(parsed.raw)) return { kind: "transfer_own", status: "transfer" } as const;
  if (parsed.direction === "in" && ownBalancePaidOut(parsed.raw)) return { kind: "transfer_own", status: "transfer" } as const;
  if (parsed.direction === "in" && /\bloan\b/i.test(parsed.counterparty)) return { kind: "loan_in", status: "loan" } as const;
  // Loading the person's own prepaid card moves their own money; the card's spending is what counts.
  if (parsed.direction === "in" && /\bprepaid card top-?up\b/i.test(parsed.counterparty)) return { kind: "transfer_own", status: "transfer" } as const;
  return { kind: "payment", status: "needs_label" } as const;
}

/** Parse before opening a production transaction; unfamiliar banks may call a model. */
export async function prepareBankText(
  deps: IngestDeps,
  profile: UserProfile,
  text: string,
  options: IngestOptions,
): Promise<PreparedBankText> {
  // A declined card payment moved no money: never logged, and never worth asking the model about.
  // Nor is money waiting to be withdrawn: the withdrawal is what counts.
  if (isDeclined(text) || isWaitingPayout(text)) return { parsed: [], readBy: "rules" };
  const now = options.receivedAt ?? deps.now;
  // Texts from MoMo, GCB and Hubtel that the rules skipped are notices, not payments.
  // The iPhone shortcut sends no sender, so a text that speaks as Hubtel ("your Hubtel wallet", "via Hubtel") or MTN
  // ("Y'ello") counts as theirs too. A bank text that merely pays Hubtel or MTN still goes to the model.
  const knownSender = /gcb|hubtel|momo|mobile ?money|\bmtn\b/i.test(options.sender ?? "") ||
    /\byour hubtel wallet\b|\bvia\s+(?:https?:\/\/)?(?:www\.)?hubtel\b|^\s*Y'?ello\b/i.test(text);
  // Forwarded texts can be from anyone, so outside MoMo and GCB the model decides what's a payment, not
  // the loose "GHS plus a money word" rule, which would take "I've sent you GHS 50" from a friend.
  const modelReads = Boolean(deps.readUnknown) && !knownSender && options.channel !== "screenshot";
  let parsed = parseBankText(text, { now, timeZone: profile.timezone, sender: options.sender, loose: !modelReads });
  let readBy: BankMessage["readBy"] = "rules";
  // A bank Alfred has no rules for: the model reads it, and the server checks its figures against the text.
  if (parsed.length === 0 && deps.readUnknown && modelReads && looksLikeMoney(text)) {
    parsed = await deps.readUnknown(text, { sender: options.sender ?? null, now, ownerId: profile.profileId });
    readBy = "model";
  }
  return { parsed, readBy };
}

/** What live ingest would do with a text, worked out without writing anything or calling a model. */
export type BankTextPreview =
  | { read: false; reason: "declined" | "unread" }
  | {
      read: true;
      movement: ParsedBankMessage;
      type: "payment" | "own_transfer" | "card_hold";
      /** would_log: filed with no question. would_ask: Alfred asks what it was. pending: a card hold. */
      status: "would_log" | "would_ask" | "pending";
    };

export async function previewBankText(
  deps: Pick<IngestDeps, "bank" | "now">,
  profile: UserProfile,
  text: string,
  options: Pick<IngestOptions, "receivedAt">,
): Promise<BankTextPreview> {
  if (isDeclined(text)) return { read: false, reason: "declined" };
  // Live ingest hands texts the rules can't read to the model; test mode never calls it.
  const [movement] = parseBankText(text, { now: options.receivedAt ?? deps.now, timeZone: profile.timezone, loose: false });
  if (!movement) return { read: false, reason: "unread" };
  if (movement.hold) return { read: true, movement, type: "card_hold", status: "pending" };
  const { kind } = classify(movement, await deps.bank.accountNames(profile.profileId));
  if (kind === "transfer_own") return { read: true, movement, type: "own_transfer", status: "would_log" };
  if (kind !== "payment") return { read: true, movement, type: "payment", status: "would_log" };
  const rule = learnable(movement.counterparty) ? await deps.bank.getRule(profile.profileId, payeeKey(movement.counterparty)) : null;
  const merchant = movement.direction === "out" && classifyPayee(movement.counterparty).kind === "merchant";
  return { read: true, movement, type: "payment", status: rule || merchant ? "would_log" : "would_ask" };
}

/** Stores and classifies each parsed movement; used directly by in-memory callers. */
export async function ingestBankText(
  deps: IngestDeps, profile: UserProfile, text: string, options: IngestOptions,
): Promise<{ outcomes: IngestOutcome[]; duplicates: number; found: number; durableMessageIds: string[] }> {
  return ingestPreparedBankText(deps, profile, await prepareBankText(deps, profile, text, options), options);
}

/** Server-prepared data only. Production invokes this inside the ingest transaction. */
/**
 * What a stored text is, once it's clear it isn't one side of a transfer: an entry the person
 * already told Alfred about, a refund, a loan being paid back, or a payee Alfred knows.
 * Otherwise it still needs a label.
 */
async function settle(
  deps: IngestDeps, profile: UserProfile, stored: BankMessage,
  { refund, categories, feeRecorded, merchants }: { refund: boolean; categories: Awaited<ReturnType<typeof readCategories>>; feeRecorded: boolean; merchants: boolean },
): Promise<IngestOutcome> {
  const manual = await findManualMatch(deps, profile, stored);
  if (manual) {
    await deps.bank.updateMessage(profile.profileId, stored.id, { status: "matched", transactionId: manual });
    return { message: { ...stored, status: "matched", transactionId: manual }, outcome: "matched", feeRecorded };
  }

  if (refund) {
    return { ...(await fileRefund(deps, profile, stored, categories)), feeRecorded };
  }

  // Money from someone who owes the person, or to someone the person owes, is asked about even when Alfred knows the payee: it may be paying back.
  const settling = stored.direction === "in" ? owedBy : oweTo;
  if (deps.loans && learnable(stored.counterparty) && (await settling(deps.loans, profile.profileId, stored.counterparty))) {
    return { message: stored, outcome: "needs_label", feeRecorded };
  }

  const rule = learnable(stored.counterparty) ? await deps.bank.getRule(profile.profileId, payeeKey(stored.counterparty)) : null;
  // A payee the person said is always money between their own accounts.
  if (rule?.kind === "transfer") {
    await deps.bank.updateMessage(profile.profileId, stored.id, { status: "transfer", kind: "transfer_own" });
    return { message: { ...stored, status: "transfer", kind: "transfer_own" }, outcome: "transfer", feeRecorded };
  }
  // Someone who chips in toward a bill: their money lowers that category's spending.
  if (rule?.kind === "chip_in") {
    const billCategory = stored.direction === "in" ? normalizeCategory(rule.category, "expense", categories) : null;
    if (billCategory) {
      const id = await record(deps, profile, stored, { type: "expense", amount: `-${stored.amount}`, category: billCategory, description: rule.description || chipInDescription(stored) });
      await deps.bank.updateMessage(profile.profileId, stored.id, { status: "recorded", transactionId: id });
      return { message: { ...stored, status: "recorded", transactionId: id }, outcome: "recorded", category: billCategory, chipIn: true, feeRecorded };
    }
    return { message: stored, outcome: "needs_label", feeRecorded };
  }
  const type = stored.direction === "out" ? "expense" : "income";
  // A payee that funds an investment files under Investment; money back from it is ordinary money in.
  const category = rule ? normalizeCategory(rule.kind === "investment" ? investmentCategory(stored.direction) : rule.category, type, categories) : null;
  if (rule && category) {
    const id = await record(deps, profile, stored, { type, amount: stored.amount, category, description: rule.description || describe(stored) });
    await deps.bank.updateMessage(profile.profileId, stored.id, { status: "recorded", transactionId: id });
    return { message: { ...stored, status: "recorded", transactionId: id }, outcome: "recorded", category, feeRecorded };
  }

  // Well-known merchants (ECG, Bolt, DSTV…) don't need asking about, except by the automation, which asks about every text.
  const payee = merchants && stored.direction === "out" ? classifyPayee(stored.counterparty) : null;
  if (payee?.kind === "merchant") {
    const description = payee.label || titleCase(stored.counterparty);
    const id = await record(deps, profile, stored, { type: "expense", amount: stored.amount, category: payee.category, description });
    await deps.bank.updateMessage(profile.profileId, stored.id, { status: "recorded", transactionId: id });
    return { message: { ...stored, status: "recorded", transactionId: id }, outcome: "recorded", category: payee.category, feeRecorded };
  }

  return { message: stored, outcome: "needs_label", feeRecorded };
}

/** Whether a new automation text could be one side of a transfer: one Alfred holds, or one whose other side is already here. */
async function mayBeTransfer(deps: IngestDeps, profile: UserProfile, stored: BankMessage, routes: TransferRoute[]): Promise<boolean> {
  if (mightBeTransferSide(stored, routes)) return true;
  const moved = Date.parse(stored.occurredAt);
  const nearby = await deps.bank.listBetween(profile.profileId, new Date(moved - 2 * LATE_MS).toISOString(), new Date(moved + 2 * LATE_MS).toISOString());
  return automationTransferPairs([stored], nearby, await deps.bank.accountNames(profile.profileId), new Set(), knownRoutes(routes)).length > 0;
}

/**
 * Settles a held text whose other side never came, as if it had just arrived.
 * `merchants` files well-known merchants too; an automation text that just
 * arrived waits for its reason instead.
 */
export async function settleHeld(deps: IngestDeps, profile: UserProfile, held: BankMessage, { merchants }: { merchants: boolean }): Promise<IngestOutcome> {
  await deps.bank.updateMessage(profile.profileId, held.id, { heldUntil: null });
  const categories = await readCategories(deps.ledger, profile.profileId);
  return settle(deps, profile, { ...held, heldUntil: null }, { refund: false, categories, feeRecorded: Boolean(held.feeTransactionId), merchants });
}

export async function ingestPreparedBankText(
  deps: IngestDeps, profile: UserProfile, prepared: PreparedBankText, options: IngestOptions,
): Promise<{ outcomes: IngestOutcome[]; duplicates: number; found: number; durableMessageIds: string[] }> {
  const { parsed, readBy } = prepared;
  const categories = await readCategories(deps.ledger, profile.profileId);
  const names = await deps.bank.accountNames(profile.profileId);
  const ignored = await deps.bank.ignoredAccounts(profile.profileId);
  const routes = options.channel === "shortcut" ? await deps.bank.routes(profile.profileId) : [];
  const outcomes: IngestOutcome[] = [];
  const durableMessageIds: string[] = [];
  let duplicates = 0;

  for (const item of parsed) {
    // Texts from an account that isn't the person's money, like a parent's they manage, are left out entirely.
    const account = accountOf(item.raw);
    if (account && ignored.includes(account)) continue;
    const { kind, status } = classify(item, names);
    const row: NewBankMessage = {
      ownerId: profile.profileId,
      source: item.source,
      channel: options.channel,
      externalId: item.externalId,
      textHash: item.fingerprint,
      direction: item.direction,
      kind: kind === "payment" && item.hold ? "card_hold" : kind,
      amount: item.amount,
      fee: item.fee,
      currency: profile.currency,
      counterparty: item.counterparty,
      balance: item.balance,
      occurredAt: item.occurredAt,
      status,
      raw: item.raw,
      readBy,
    };
    let stored = await deps.bank.insertMessage(row);
    // A text with no ID and no date is only a repeat if the same wording came in the last few minutes; later, it's a new payment.
    let repeatOf: string | null = null;
    if (!stored && !item.externalId && !item.dated) {
      const arrived = (options.receivedAt ?? deps.now).getTime();
      const last = await deps.bank.latestCopy(profile.profileId, item.fingerprint);
      if (last && arrived - Date.parse(last.createdAt) > REPEAT_WINDOW_MS) stored = await deps.bank.insertMessage({ ...row, textHash: `${item.fingerprint}:${arrived}` });
      else repeatOf = last?.id ?? null;
    }
    if (!stored) {
      duplicates += 1;
      const existing = repeatOf ? { id: repeatOf } : await deps.bank.findMessageByIdentity(profile.profileId, { source: item.source, externalId: item.externalId, textHash: item.fingerprint });
      if (existing) durableMessageIds.push(existing.id);
      if (item.dated) await deps.bank.correctDate(profile.profileId, item.fingerprint, item.occurredAt);
      continue;
    }
    durableMessageIds.push(stored.id);

    let feeRecorded = false;
    if (Number(stored.fee) > 0) {
      const feeId = await record(deps, profile, stored, {
        type: "expense",
        amount: stored.fee,
        category: "Fees",
        description: `${stored.source === "other" ? "Bank" : sourceName(stored.source)} fee${stored.counterparty ? ` · ${titleCase(stored.counterparty)}` : ""}`,
        suffix: ":fee",
      });
      await deps.bank.updateMessage(profile.profileId, stored.id, { feeTransactionId: feeId });
      stored.feeTransactionId = feeId;
      feeRecorded = true;
    }

    // Several texts can be one payment, like Absa's debit, transfer and fee: link them so it's counted once.
    const linked = await linkRelated(deps, profile, stored);
    if (linked) {
      outcomes.push({ ...linked, feeRecorded });
      continue;
    }

    if (status !== "needs_label") {
      outcomes.push({ message: stored, outcome: status, feeRecorded });
      continue;
    }

    // A debit that may be a card payment already counted while on hold is asked about before it counts.
    if (stored.kind === "hold_settle") {
      outcomes.push({ message: stored, outcome: "needs_label", feeRecorded });
      continue;
    }

    // While Alfred is still learning a bank's texts, the person confirms each payment, so a misreading can't slip in.
    if (stored.readBy === "model" && !(await trustsReading(deps.bank, profile.profileId, stored.source))) {
      outcomes.push({ message: stored, outcome: "needs_label", feeRecorded });
      continue;
    }

    // A text that may be one side of a transfer between the person's own accounts waits for its other side
    // before it's matched to anything they told Alfred by hand: the transfer check comes first.
    if (options.channel === "shortcut" && await mayBeTransfer(deps, profile, stored, routes)) {
      outcomes.push({ message: stored, outcome: "needs_label", feeRecorded });
      continue;
    }

    outcomes.push(await settle(deps, profile, stored, { refund: Boolean(item.refund), categories, feeRecorded, merchants: options.channel !== "shortcut" || stored.kind === "card_hold" }));
  }

  return { outcomes, duplicates, found: parsed.length, durableMessageIds };
}

/** What an automation text still waiting at midnight is logged as when nothing else explains it. */
export const AUTOMATIC_CATEGORY = { in: "Money in", out: "Money out" } as const;

/** Files a payment the automation picked up that nothing explained by midnight. Money out counts as spending, money in as income. */
export async function logAutomatically(deps: IngestDeps, profile: UserProfile, message: BankMessage): Promise<IngestOutcome> {
  const direction = message.direction === "out" ? "out" : "in";
  const category = AUTOMATIC_CATEGORY[direction];
  const id = await record(deps, profile, message, { type: direction === "out" ? "expense" : "income", amount: message.amount, category, description: describe(message) });
  await deps.bank.updateMessage(profile.profileId, message.id, { status: "recorded", transactionId: id });
  return { message: { ...message, status: "recorded", transactionId: id }, outcome: "recorded", category, feeRecorded: Boolean(message.feeTransactionId) };
}

/** How far back a refund looks for the payment it gives back. */
const REFUND_WINDOW_MS = 90 * 86_400_000;

/**
 * A refund or reversal lowers the spending of the payment it gives back: an
 * earlier filed payment to the same counterparty for the same amount. With no
 * such payment it counts as money in under Refund.
 */
async function fileRefund(deps: IngestDeps, profile: UserProfile, stored: BankMessage, categories: Awaited<ReturnType<typeof readCategories>>): Promise<Omit<IngestOutcome, "feeRecorded">> {
  const at = Date.parse(stored.occurredAt);
  const key = payeeKey(stored.counterparty);
  const candidates = key
    ? (await deps.bank.listBetween(profile.profileId, new Date(at - REFUND_WINDOW_MS).toISOString(), stored.occurredAt)).filter(
        (item) => item.direction === "out" && item.currency === stored.currency && Number(item.amount) === Number(stored.amount) && item.transactionId && payeeKey(item.counterparty) === key,
      )
    : [];
  const ledger = candidates.length ? await deps.ledger.listTransactions(profile.profileId) : [];
  const refunded = new Set(ledger.filter((item) => item.status === "active" && item.description.startsWith(REFUND_PREFIX)).map((item) => item.notes));
  const original = candidates
    .map((item) => ledger.find((row) => row.transactionId === item.transactionId && row.status === "active" && row.type === "expense"))
    .filter((row) => row && !refunded.has(row.transactionId))
    .at(-1);
  const name = stored.counterparty ? titleCase(stored.counterparty) : "";
  if (original) {
    const id = await record(deps, profile, stored, { type: "expense", amount: `-${stored.amount}`, category: original.category, description: `${REFUND_PREFIX}${original.description || name}`, notes: original.transactionId });
    await deps.bank.updateMessage(profile.profileId, stored.id, { status: "recorded", transactionId: id });
    return { message: { ...stored, status: "recorded", transactionId: id }, outcome: "recorded", category: original.category, refund: true };
  }
  const category = normalizeCategory("Refund", "income", categories) ?? "Refund";
  const id = await record(deps, profile, stored, { type: "income", amount: stored.amount, category, description: `${REFUND_PREFIX}${name || "Refund"}` });
  await deps.bank.updateMessage(profile.profileId, stored.id, { status: "recorded", transactionId: id });
  return { message: { ...stored, status: "recorded", transactionId: id }, outcome: "recorded", category, refund: true };
}

const REFUND_PREFIX = "Refund · ";

/** Investments are a category: money put in is spending under Investment, money taken out comes back as Other. */
export function investmentCategory(direction: BankMessage["direction"]): string {
  return direction === "out" ? "Investment" : "Other";
}

/**
 * Links a new text to others about the same payment. Returns its outcome when
 * that settles it (a duplicate, or a fee), or null to carry on as usual. A
 * bare debit that may be a card payment already on hold is marked
 * `hold_settle` so it's asked about.
 */
async function linkRelated(deps: IngestDeps, profile: UserProfile, stored: BankMessage): Promise<Omit<IngestOutcome, "feeRecorded"> | null> {
  const joined = await joinPayeeConfirmation(deps, profile, stored);
  if (joined) return joined;
  // A Hubtel app payment texts twice: Hubtel names the sender, MoMo holds the money under "Credit.Inv".
  // The MoMo credit is the one that counts (it's in the MoMo account and balance); it takes the sender's name.
  const hubtelTwin = await hubtelSendTwin(deps.bank, stored);
  if (hubtelTwin) {
    const [notice, credit] = isHubtelSendNotice(stored) ? [stored, hubtelTwin] : [hubtelTwin, stored];
    await deps.bank.updateMessage(profile.profileId, notice.id, { status: "skipped", transactionId: null });
    // A late twin may already have been logged on its own: the MoMo credit is the one that counts.
    if (notice.transactionId) await deps.ledger.updateTransaction(profile.profileId, notice.transactionId, { status: "deleted" });
    if (credit.status === "needs_label") await deps.bank.updateMessage(profile.profileId, credit.id, { counterparty: notice.counterparty });
    if (stored === notice) return { message: { ...stored, status: "skipped" }, outcome: "skipped" };
    if (credit.status === "needs_label") stored.counterparty = notice.counterparty;
  }
  // A bill-pay purchase texts twice: MoMo only says "Bills.INV", the shop's own receipt says who it was.
  // The MoMo payment is the one that counts; it takes the shop's name so the shop can be recognised.
  const billTwin = await billPayTwin(deps.bank, stored);
  if (billTwin) {
    const [receipt, payment] = isBillPay(stored) ? [billTwin, stored] : [stored, billTwin];
    const shop = titleCase(receipt.counterparty.trim() || receipt.source);
    if (payment.status === "needs_label") {
      await deps.bank.updateMessage(profile.profileId, payment.id, { counterparty: shop });
      payment.counterparty = shop;
    }
    // The receipt came second: a shop Alfred knows files the waiting payment now, with no question. An automation text still asks.
    const known = stored === receipt && payment.status === "needs_label" && payment.channel !== "shortcut" ? classifyPayee(shop) : null;
    if (known?.kind === "merchant") {
      await applyLabel(deps, profile, payment.id, { kind: "category", category: known.category, description: known.label || shop }, { learn: false });
      payment.transactionId = (await deps.bank.getMessage(profile.profileId, payment.id))?.transactionId ?? null;
    }
    // A receipt that texted first and was logged on its own gives way to the payment, which is the one that counts.
    if (receipt.transactionId && receipt.transactionId !== payment.transactionId) await deps.ledger.updateTransaction(profile.profileId, receipt.transactionId, { status: "deleted" });
    await deps.bank.updateMessage(profile.profileId, receipt.id, { status: "matched", transactionId: payment.transactionId });
    if (stored === receipt) return { message: { ...stored, status: "matched", transactionId: payment.transactionId }, outcome: "matched" };
  }
  const around = await nearby(deps.bank, stored);
  if (isBare(stored)) {
    // The named text for the same payment already counts it; this one only adds the balance.
    const twin = namedTwin(stored, around);
    if (twin) {
      await deps.bank.updateMessage(profile.profileId, stored.id, { status: "matched", transactionId: twin.transactionId });
      return { message: { ...stored, status: "matched", transactionId: twin.transactionId }, outcome: "matched" };
    }
    const payment = feeFor(stored, around);
    if (payment) {
      const id = await record(deps, profile, stored, { type: "expense", amount: stored.amount, category: "Fees", description: feeDescription(stored, payment, titleCase) });
      await deps.bank.updateMessage(profile.profileId, stored.id, { status: "recorded", transactionId: id });
      return { message: { ...stored, status: "recorded", transactionId: id }, outcome: "recorded", category: "Fees" };
    }
    if (await holdFor(deps.bank, stored)) {
      await deps.bank.updateMessage(profile.profileId, stored.id, { kind: "hold_settle" });
      stored.kind = "hold_settle";
    }
  } else {
    const twin = bareTwin(stored, around);
    // Already filed from its bare twin, before the named text arrived: link to that.
    if (twin?.status === "recorded" && twin.transactionId) {
      await deps.bank.updateMessage(profile.profileId, stored.id, { status: "matched", transactionId: twin.transactionId });
      return { message: { ...stored, status: "matched", transactionId: twin.transactionId }, outcome: "matched" };
    }
    // Otherwise this named text is the one to ask about, and the bare one stops waiting.
    if (twin?.status === "needs_label") await deps.bank.updateMessage(profile.profileId, twin.id, { status: "matched" });
  }
  // Fee texts that arrived before the payment they belong to.
  for (const fee of feesAround(stored, around)) {
    const id = await record(deps, profile, fee, { type: "expense", amount: fee.amount, category: "Fees", description: feeDescription(fee, stored, titleCase) });
    await deps.bank.updateMessage(profile.profileId, fee.id, { status: "recorded", transactionId: id });
  }
  return null;
}

/** How far apart a payee's confirmation and the bank's own text can say the money moved and still be one payment. */
const PAYEE_JOIN_MS = 5 * 60_000;

/**
 * A payee's confirmation ("MTN payment accepted … Amt GHS 10.0") says who was paid but not from which account;
 * the bank's debit says the account and when, but not who. Either may arrive first, the bank's even a day late.
 * The one already here keeps the entry and gains what it lacked; the newcomer is matched to it. Only a bank text
 * that states its time, within minutes of the confirmation, joins, and only when it is the single candidate:
 * otherwise nothing joins and the lookalike question asks.
 */
async function joinPayeeConfirmation(deps: IngestDeps, profile: UserProfile, stored: BankMessage): Promise<Omit<IngestOutcome, "feeRecorded"> | null> {
  const confirmation = isPayeeConfirmation(stored.raw);
  const accountText = (item: BankMessage) => item.source !== "other" && !isPayeeConfirmation(item.raw);
  // A receipt that names the app it was paid through ("via Hubtel") joins that app's debit, which states no time
  // of its own: both texts arrive as the purchase happens. Any other bank text must say when the money moved.
  const throughApp = (debit: BankMessage, payee: BankMessage) => paidVia(payee.raw) === debit.source;
  const bankDebit = (debit: BankMessage, payee: BankMessage) => accountText(debit) && (statesTime(debit.raw) || throughApp(debit, payee));
  if (stored.direction !== "out" || !(confirmation || accountText(stored))) return null;
  const at = Date.parse(stored.occurredAt);
  const around = await deps.bank.listBetween(profile.profileId, new Date(at - PAYEE_JOIN_MS).toISOString(), new Date(at + PAYEE_JOIN_MS).toISOString());
  const claimed = new Set(around.filter((item) => item.status === "matched" && item.transactionId).map((item) => item.transactionId));
  // A bank text that names someone must name the same payee.
  // The app's own debit names only its wallet, never the seller.
  const samePayee = (debit: BankMessage, payee: BankMessage) => !debit.counterparty.trim() || throughApp(debit, payee) || payeeKey(debit.counterparty).includes(payeeKey(payee.counterparty));
  const candidates = around.filter((item) =>
    item.id !== stored.id && item.direction === "out" && item.kind === "payment" && (item.status === "needs_label" || item.status === "recorded") &&
    item.currency === stored.currency && Number(item.amount) === Number(stored.amount) && !(item.transactionId && claimed.has(item.transactionId)) &&
    (confirmation ? bankDebit(item, stored) && samePayee(item, stored) : isPayeeConfirmation(item.raw) && bankDebit(stored, item) && samePayee(stored, item)));
  if (candidates.length !== 1) return null;
  const [other] = candidates;

  if (!confirmation) {
    // The bank's text came second: the payee's entry now knows the account it was paid from.
    await deps.bank.updateMessage(profile.profileId, stored.id, { status: "matched", transactionId: other.transactionId });
    if (other.transactionId) await deps.ledger.updateTransaction(profile.profileId, other.transactionId, { paymentMethod: sourceName(stored.source) });
    return { message: { ...stored, status: "matched", transactionId: other.transactionId }, outcome: "matched" };
  }

  // The bank's text came first: its entry takes the payee's name, and is filed now if it was still waiting.
  await deps.bank.updateMessage(profile.profileId, other.id, { counterparty: stored.counterparty });
  let debit: BankMessage = { ...other, counterparty: stored.counterparty };
  if (debit.transactionId) await deps.ledger.updateTransaction(profile.profileId, debit.transactionId, { description: describe(debit) });
  else {
    debit = (await settleHeld(deps, profile, debit, { merchants: debit.channel !== "shortcut" })).message;
  }
  await deps.bank.updateMessage(profile.profileId, stored.id, { status: "matched", transactionId: debit.transactionId });
  return { message: { ...stored, status: "matched", transactionId: debit.transactionId }, outcome: "matched" };
}

export type Label =
  /** `forMonth` (YYYY-MM) counts it in the month it's for, like November's rent paid in October. */
  | { kind: "category"; category: string; description?: string | null; forMonth?: string | null; includedFee?: string | null }
  | { kind: "transfer" }
  | { kind: "skip" }
  /** Money the person handled for someone else (received and passed on, or paid on their behalf), excluded from personal income and spending while keeping any bank fee. */
  | { kind: "pass_through"; person?: string | null; note?: string | null }
  /** A refund that lowers the spending category of the original purchase rather than counting as income. */
  | { kind: "refund"; category: string; description?: string | null }
  /** Money the person lent out; `person` names who, when the message doesn't. */
  | { kind: "lent"; person?: string | null; note?: string | null }
  /** Money coming back from someone who owed the person. */
  | { kind: "repaid"; person?: string | null }
  /** Money someone lent the person, which they now owe back. */
  | { kind: "borrowed"; person?: string | null; note?: string | null }
  /** The person paying back money they borrowed. */
  | { kind: "paid_back"; person?: string | null }
  /** Money into an investment (or out of it, for money coming in); `investment` names which, or the payee does. */
  | { kind: "invest"; investment?: string | null }
  /** Someone's share of a bill the person paid, like a housemate's part of the internet. */
  /** `person` is whose share it is when someone else sent it for them, like a friend paying on a housemate's behalf. */
  | { kind: "chip_in"; category: string; description?: string | null; person?: string | null };

export type LabelResult = { ok: true; text: string; changes: LabelChange[] } | { ok: false; text: string };

/** The answer for money moving between the person's own accounts, on every button that offers it. */
export const BETWEEN_ACCOUNTS = "Between my accounts";

/** An automation text logged as income or spending, which can still be marked Between my accounts. */
export function loggedAutomatically(message: Pick<BankMessage, "channel" | "kind" | "status" | "transactionId">): boolean {
  return (message.channel === "shortcut" || message.channel === "mac") && message.kind === "payment" && message.status === "recorded" && Boolean(message.transactionId);
}

/** "Kofi Mensah's share", for a chip-in with no description of its own. */
function chipInDescription(message: BankMessage): string {
  return `${titleCase(message.counterparty) || "Someone"}'s share`;
}

/** Who a payment was to or from, as a name a person would say. */
function personFor(message: BankMessage, named?: string | null): string | null {
  const payee = learnable(message.counterparty) && classifyPayee(message.counterparty).kind === "person" ? titleCase(message.counterparty) : null;
  // "Debby" for a payment to DEBORAH AMA… is the payee, by their full name.
  if (named?.trim() && !(payee && findPerson([{ personKey: personKey(payee) }], named))) return titleCase(named.trim()).slice(0, 120);
  return payee;
}

const LOAN_KINDS = { lent: "loan_out", repaid: "loan_repay", borrowed: "loan_in", paid_back: "loan_repay" } as const;

/** Why a loan label can't fit the way the money moved, or null when it fits. */
function loanDirectionProblem(kind: keyof typeof LOAN_KINDS, direction: BankMessage["direction"], money: string): string | null {
  if (kind === "lent" && direction !== "out") return `${money} came in, so it can't be money you lent. Did someone lend it to you, or pay you back?`;
  if (kind === "repaid" && direction !== "in") return `${money} went out, so it can't be someone paying you back.`;
  if (kind === "borrowed" && direction !== "in") return `${money} went out, so it can't be money someone lent you. Did you lend it, or pay someone back?`;
  if (kind === "paid_back" && direction !== "out") return `${money} came in, so it can't be you paying someone back.`;
  return null;
}

/** What Alfred says after a loan label, with where things now stand with that person. */
async function loanReply(loans: LoanStore, ownerId: string, kind: keyof typeof LOAN_KINDS, person: string, money: string): Promise<string> {
  if (kind === "lent" || kind === "repaid") {
    const left = await owedBy(loans, ownerId, person);
    const owes = left ? `${person} owes you ${formatAmount(left.owed, left.currency)} in total.` : `${person} has paid you back in full.`;
    return kind === "lent" ? `Noted: you lent ${person} ${money}. It isn't counted as spending. ${owes}` : `Marked ${money} from ${person} as paying you back. ${owes}`;
  }
  const left = await oweTo(loans, ownerId, person);
  const owe = left ? `You owe ${person} ${formatAmount(left.owe, left.currency)} in total.` : `You've paid ${person} back in full.`;
  return kind === "borrowed" ? `Noted: ${person} lent you ${money}. It isn't counted as income. ${owe}` : `Marked ${money} to ${person} as paying them back. It isn't counted as spending. ${owe}`;
}

/**
 * Files a held message once the person says what it was, and remembers the
 * payee for next time unless `learn` is false (the person didn't name them).
 */
export async function applyLabel(deps: IngestDeps, profile: UserProfile, messageId: string, label: Label, options: { learn?: boolean } = {}): Promise<LabelResult> {
  const message = await deps.bank.getMessage(profile.profileId, messageId);
  if (!message) return { ok: false, text: "I couldn't find that payment anymore." };
  if (message.status !== "needs_label" && !(label.kind === "transfer" && loggedAutomatically(message))) return { ok: false, text: "That one is already sorted." };
  const categories = await readCategories(deps.ledger, profile.profileId);
  const money = formatAmount(message.amount, message.currency);
  const change: LabelChange = { messageId: message.id, previous: { status: message.status, kind: message.kind }, transactionIds: [] };
  // Investments are a category: the Investment answer files the payment like any other, named after what it went into.
  if (label.kind === "invest") {
    const named = label.investment?.trim();
    label = { kind: "category", category: investmentCategory(message.direction), description: named ? (message.direction === "out" ? named : `From ${named}`) : null };
  }

  if (label.kind === "skip") {
    // For a debit that may be a card payment on hold, skipping means "yes, the same payment": it already counts.
    const hold = message.kind === "hold_settle" ? await holdFor(deps.bank, message) : null;
    if (hold) {
      await deps.bank.updateMessage(profile.profileId, message.id, { status: "matched", transactionId: hold.transactionId });
      await deps.bank.updateMessage(profile.profileId, hold.id, { kind: "payment" });
      change.heldId = hold.id;
      const what = hold.counterparty ? `the ${titleCase(hold.counterparty)} payment` : "the card payment";
      return { ok: true, text: `Got it: ${money} was ${what} going through, so it's only counted once.`, changes: [change] };
    }
    return { ok: false, text: PAYMENT_NOTICE_STAYS_PENDING };
  }
  if (label.kind === "pass_through") {
    await deps.bank.updateMessage(profile.profileId, message.id, { status: "skipped" });
    const who = (label.person?.trim() && titleCase(label.person.trim())) || (message.counterparty ? titleCase(message.counterparty) : "someone else");
    const feeNote = Number(message.fee) > 0 ? ` The ${formatAmount(message.fee, message.currency)} fee still counts under Fees.` : "";
    return {
      ok: true,
      text: `Noted: ${money} was money handled for ${who}, so it isn't counted as your ${message.direction === "out" ? "spending" : "income"}.${feeNote}`,
      changes: [change],
    };
  }
  if (label.kind === "refund") {
    if (message.direction !== "in") return { ok: false, text: `${money} went out, so it can't be a refund coming back.` };
    const refundCategory = normalizeCategory(label.category, "expense", categories);
    if (!refundCategory) return { ok: false, text: "Which spending category was the refund for? Pick one from the list." };
    const sender = titleCase(message.counterparty);
    const description = `Refund · ${label.description?.trim() || sender || "Returned purchase"}`.slice(0, 200);
    const id = await record(deps, profile, message, { type: "expense", amount: `-${message.amount}`, category: refundCategory, description });
    await deps.bank.updateMessage(profile.profileId, message.id, { status: "recorded", transactionId: id });
    change.transactionIds.push(id);
    return {
      ok: true,
      text: `Counted ${money}${sender ? ` from ${sender}` : ""} as a refund under ${refundCategory}, so it lowers what you spent there instead of counting as income.`,
      changes: [change],
    };
  }
  if (label.kind === "transfer") {
    // Already logged by the automation: its entry stops counting. Any fee still does.
    if (message.transactionId) {
      await deps.ledger.updateTransaction(profile.profileId, message.transactionId, { status: "deleted" });
      change.released = message.transactionId;
    }
    await deps.bank.updateMessage(profile.profileId, message.id, { status: "transfer", kind: "transfer_own", transactionId: null });
    const changes = [change];
    const remembers = options.learn !== false && deps.remember !== false && learnable(message.counterparty);
    if (remembers) {
      const key = payeeKey(message.counterparty);
      change.rule = { payeeKey: key, previous: await deps.bank.getRule(profile.profileId, key) };
      await deps.bank.saveRule(profile.profileId, { payeeKey: key, category: BETWEEN_ACCOUNTS, description: "", kind: "transfer" });
      // Other texts with the same payee that were waiting move too.
      for (const item of await deps.bank.listMessages(profile.profileId, "needs_label")) {
        if (item.id === message.id || payeeKey(item.counterparty) !== key || !["payment", "unknown"].includes(item.kind)) continue;
        await deps.bank.updateMessage(profile.profileId, item.id, { status: "transfer", kind: "transfer_own" });
        changes.push({ messageId: item.id, previous: { status: item.status, kind: item.kind }, transactionIds: [] });
      }
    }
    const who = titleCase(message.counterparty);
    const feeNote = Number(message.fee) > 0 ? ` The ${formatAmount(message.fee, message.currency)} fee still counts under Fees.` : "";
    return {
      ok: true,
      text: `Noted. ${money} moved between your accounts, so it isn't counted as income or spending.${feeNote}${remembers ? ` I'll do the same for ${who} from now on.` : ""}`,
      changes,
    };
  }
  if (label.kind === "lent" || label.kind === "repaid" || label.kind === "borrowed" || label.kind === "paid_back") {
    if (!deps.loans) return { ok: false, text: "I can't track loans right now." };
    const wrongWay = loanDirectionProblem(label.kind, message.direction, money);
    if (wrongWay) return { ok: false, text: wrongWay };
    // Paying back only settles a debt Alfred knows about, so a guess can't invent one.
    const settles = label.kind === "repaid" ? owedBy : label.kind === "paid_back" ? oweTo : null;
    const named = label.person?.trim() || personFor(message, null) || "";
    const known = settles ? await settles(deps.loans, profile.profileId, named) : label.person ? await owedBy(deps.loans, profile.profileId, label.person) : null;
    if (settles && !known) {
      const who = named ? titleCase(named) : null;
      return {
        ok: false,
        text:
          label.kind === "repaid"
            ? `${who ?? "That person"} doesn't owe you anything that I know of, so ${money} can't be them paying you back. If they lent it to you, say so and I'll note that you owe them.`
            : `You don't owe ${who ?? "them"} anything that I know of, so I can't count ${money} as paying them back. Tell me what it was instead.`,
      };
    }
    const person = known?.person ?? personFor(message, label.person);
    if (!person) return { ok: false, text: label.kind === "lent" ? `Who did you lend the ${money} to?` : label.kind === "borrowed" ? `Who lent you the ${money}?` : `Who was the ${money} with?` };
    const entry = await deps.loans.add(profile.profileId, {
      person,
      kind: label.kind,
      amount: message.amount,
      currency: message.currency,
      occurredAt: message.occurredAt,
      note: label.kind === "lent" || label.kind === "borrowed" ? (label.note ?? "").trim() : "",
      bankMessageId: message.id,
    });
    await deps.bank.updateMessage(profile.profileId, message.id, { status: label.kind, kind: LOAN_KINDS[label.kind] });
    change.loanId = entry.id;
    return { ok: true, text: await loanReply(deps.loans, profile.profileId, label.kind, person, money), changes: [change] };
  }

  if (label.kind === "chip_in") {
    if (message.direction !== "in") return { ok: false, text: `${money} went out, so it can't be someone's share coming in.` };
    const billCategory = normalizeCategory(label.category, "expense", categories);
    if (!billCategory) return { ok: false, text: "Which bill was it a share of? Pick a spending category." };
    const sender = titleCase(message.counterparty);
    // Money can come from someone paying on another person's behalf: the share is theirs, not the sender's.
    const owner = label.person?.trim() && !findPerson([{ personKey: personKey(sender) }], label.person) ? titleCase(label.person.trim()).slice(0, 120) : sender;
    const via = owner !== sender && sender ? `, sent by ${sender}` : "";
    const description = `${owner ? `${owner}'s share` : "A share"}${label.description?.trim() ? ` of ${label.description.trim()}` : ""}${via}`.slice(0, 200);
    const id = await record(deps, profile, message, { type: "expense", amount: `-${message.amount}`, category: billCategory, description });
    await deps.bank.updateMessage(profile.profileId, message.id, { status: "recorded", transactionId: id });
    change.transactionIds.push(id);
    // Someone who pays for other people may send money for other reasons too, so only a sender paying their own share is learned.
    const remembers = options.learn !== false && deps.remember !== false && !via && learnable(message.counterparty) && !looksLikeOwner(message.counterparty, profile.preferredName);
    if (remembers) {
      const key = payeeKey(message.counterparty);
      change.rule = { payeeKey: key, previous: await deps.bank.getRule(profile.profileId, key) };
      await deps.bank.saveRule(profile.profileId, { payeeKey: key, category: billCategory, description, kind: "chip_in" });
    }
    return {
      ok: true,
      text: `Counted ${money}${via ? ` from ${sender} as ${owner}'s` : ` from ${sender || "them"} as their`} share of ${billCategory}, so it lowers what you spent there instead of counting as income.${remembers ? ` I'll treat money from ${sender} this way from now on.` : ""}`,
      changes: [change],
    };
  }

  const type = message.direction === "out" ? "expense" : "income";
  const category = normalizeCategory(label.category, type, categories);
  if (!category) {
    return { ok: false, text: message.direction === "in"
      ? `${money} came in, so it can't be ${label.category} spending. If it was money onto your own card or account to pay for something, choose Between my accounts, and tell me which payment it paid for.`
      : `${label.category} isn't one of the categories I use for spending. Pick one below or tell me in other words.` };
  }
  const splitFee = label.includedFee ? canonicalizeAmount(label.includedFee) : null;
  if (label.includedFee && (!splitFee || type !== "expense" || toMinor(splitFee) <= 0 || toMinor(splitFee) >= toMinor(message.amount))) {
    return { ok: false, text: `The included fee must be less than ${money}.` };
  }
  const principalAmount = splitFee ? ((toMinor(message.amount) - toMinor(splitFee)) / 100).toFixed(2) : message.amount;
  const paidOn = zonedYmd(new Date(message.occurredAt), profile.timezone);
  const countsIn = monthItsFor(paidOn, label.forMonth, label.description);
  const description = `${label.description?.trim() || describe(message)}${countsIn ? ` (paid ${formatDisplayDate(paidOn).replace(/ \d{4}$/, "")})` : ""}`;
  const dateOverride = countsIn ? `${countsIn}-01` : undefined;
  const id = await record(deps, profile, message, { type, amount: principalAmount, category, description, date: dateOverride });
  await deps.bank.updateMessage(profile.profileId, message.id, { status: "recorded", transactionId: id });
  change.transactionIds.push(id);
  if (splitFee) {
    const feeId = await record(deps, profile, message, {
      type: "expense",
      amount: splitFee,
      category: "Fees",
      description: `Fees · ${description}`,
      suffix: ":included-fee",
      date: dateOverride,
    });
    change.transactionIds.push(feeId);
  }
  const changes = [change];
  const remembers = options.learn !== false && deps.remember !== false && learnable(message.counterparty) && !VAGUE.has(category) && !looksLikeOwner(message.counterparty, profile.preferredName);
  let alsoFiled = 0;
  if (remembers) {
    const key = payeeKey(message.counterparty);
    const ruleDescription = label.description?.trim() ? description : "";
    change.rule = { payeeKey: key, previous: await deps.bank.getRule(profile.profileId, key) };
    await deps.bank.saveRule(profile.profileId, { payeeKey: key, category, description: ruleDescription });
    // Other payments to the same payee that were waiting can be filed now too.
    const same = (await deps.bank.listMessages(profile.profileId, "needs_label")).filter(
      (item) => item.direction === message.direction && payeeKey(item.counterparty) === key,
    );
    for (const item of same) {
      const otherId = await record(deps, profile, item, { type, amount: item.amount, category, description: ruleDescription || describe(item) });
      await deps.bank.updateMessage(profile.profileId, item.id, { status: "recorded", transactionId: otherId });
      changes.push({ messageId: item.id, previous: { status: item.status, kind: item.kind }, transactionIds: [otherId] });
      alsoFiled += 1;
    }
  }
  const who = titleCase(message.counterparty);
  const extra = alsoFiled > 0 ? ` I've also filed ${alsoFiled} other payment${alsoFiled === 1 ? "" : "s"} to ${who} the same way.` : "";
  const feeSplitNote = splitFee ? ` (${formatAmount(principalAmount, message.currency)} under ${category} + ${formatAmount(splitFee, message.currency)} under Fees)` : "";
  return {
    ok: true,
    text: `Filed ${money} under ${category}${feeSplitNote}${countsIn ? `, counted in ${monthName(countsIn)} since that's the month it's for` : ""}.${remembers ? ` I'll file ${who} as ${category} from now on.${extra}` : ""}`,
    changes,
  };
}

/**
 * Stops counting texts from an account that isn't the person's money, like a
 * parent's account they manage: notes it in their notebook so future texts are
 * left out, skips payments from it still waiting for a label, and forgets its
 * balances. Returns how many waiting payments it skipped.
 */
export async function ignoreAccount(bank: BankStore, notebook: NotebookStore, ownerId: string, account: string, note: string): Promise<number> {
  await notebook.add(ownerId, { note, account });
  let skipped = 0;
  for (const message of await bank.listMessages(ownerId)) {
    if (accountOf(message.raw) !== account) continue;
    const waiting = message.status === "needs_label";
    if (waiting) skipped += 1;
    await bank.updateMessage(ownerId, message.id, { ...(waiting ? { status: "skipped" as const } : {}), balance: null });
  }
  return skipped;
}

/** What the main conversation may do with the person's bank texts. */
export function bankAccess(bank: BankStore, notebook: NotebookStore | null | undefined, ownerId: string): BankAccess {
  return {
    ignoreAccount: notebook ? (account, note) => ignoreAccount(bank, notebook, ownerId, account, note) : null,
    balances: () => bank.latestBalances(ownerId),
    waiting: async () => (await bank.listMessages(ownerId, "needs_label")).map((item) => ({ direction: item.direction, amount: item.amount, currency: item.currency, occurredAt: item.occurredAt })),
  };
}

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function monthName(month: string): string {
  const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1];
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * The month (YYYY-MM) a payment should count in when it's for a different
 * month from the one it was paid in: given outright, or read from a
 * description like "House contribution for November". Only a month or two
 * either side counts, so "for May" in October isn't taken literally.
 */
export function monthItsFor(paidOn: string, forMonth?: string | null, description?: string | null): string | null {
  const paid = paidOn.slice(0, 7);
  let month = forMonth && /^\d{4}-\d{2}$/.test(forMonth) ? forMonth : null;
  if (!month && description) {
    const named = description.toLowerCase().match(new RegExp(`\\bfor (${MONTH_NAMES.join("|")})\\b`))?.[1];
    if (named) {
      const year = Number(paid.slice(0, 4));
      const index = MONTH_NAMES.indexOf(named) + 1;
      const candidates = [year - 1, year, year + 1].map((item) => `${item}-${String(index).padStart(2, "0")}`);
      month = candidates.reduce((best, item) => (Math.abs(monthsBetween(paid, item)) < Math.abs(monthsBetween(paid, best)) ? item : best));
    }
  }
  if (!month || month === paid) return null;
  const gap = monthsBetween(paid, month);
  return gap >= -1 && gap <= 2 ? month : null;
}

function monthsBetween(from: string, to: string): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
}

/** Puts back everything a batch of labels changed, newest first. Returns how many payments were reopened. */
export async function undoLabels(deps: IngestDeps, profile: UserProfile, changes: LabelChange[]): Promise<number> {
  let reopened = 0;
  for (const change of [...changes].reverse()) {
    for (const id of change.transactionIds) {
      await deps.ledger.updateTransaction(profile.profileId, id, { status: "deleted" }).catch(() => undefined);
    }
    if (change.loanId && deps.loans) await deps.loans.remove(profile.profileId, change.loanId);
    if (change.heldId) await deps.bank.updateMessage(profile.profileId, change.heldId, { kind: "card_hold" });
    if (change.rule) {
      if (change.rule.previous) await deps.bank.saveRule(profile.profileId, change.rule.previous);
      else await deps.bank.deleteRule(profile.profileId, change.rule.payeeKey);
    }
    if (change.released) await deps.ledger.updateTransaction(profile.profileId, change.released, { status: "active" });
    await deps.bank.updateMessage(profile.profileId, change.messageId, { status: change.previous.status, kind: change.previous.kind, transactionId: change.released ?? null });
    reopened += 1;
  }
  return reopened;
}

/** The question Alfred asks about a held payment. */
export function labelQuestion(
  message: BankMessage,
  timeZone: string,
  ownerName = "",
  debt?: { person: string; owed: string; owe: string } | null,
  hold?: BankMessage | null,
): string {
  const money = formatAmount(message.amount, message.currency);
  const when = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone }).format(
    new Date(message.occurredAt),
  );
  // A text from a bank Alfred has no rules for: say so, so a misreading gets caught.
  const learning = message.readBy === "model" ? ` (I read this ${sourceName(message.source)} text myself. If I read it wrong, tell me what needs correcting.)` : "";
  return `${baseQuestion(message, timeZone, ownerName, debt, hold, money, when)}${learning}`;
}

function baseQuestion(
  message: BankMessage,
  timeZone: string,
  ownerName: string,
  debt: { person: string; owed: string; owe: string } | null | undefined,
  hold: BankMessage | null | undefined,
  money: string,
  when: string,
): string {
  if (message.kind === "hold_settle") {
    const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone }).format(new Date(hold?.occurredAt ?? message.occurredAt));
    const what = hold?.counterparty ? `the ${titleCase(hold.counterparty)} card payment from ${day}` : "a card payment";
    return `${money} left your ${sourceName(message.source)} account · ${when}. It matches ${what} that was on hold, which I've already counted. Is this the same payment going through?`;
  }
  if (debt && message.direction === "in" && Number(debt.owed) > 0) {
    return `${money} came in from ${titleCase(message.counterparty)} · ${when}. ${debt.person} owes you ${formatAmount(debt.owed, message.currency)}. Is this paying you back?`;
  }
  if (debt && message.direction === "out" && Number(debt.owe) > 0) {
    return `${money} went to ${titleCase(message.counterparty)} · ${when}. You owe ${debt.person} ${formatAmount(debt.owe, message.currency)}. Is this paying them back?`;
  }
  if (looksLikeOwner(message.counterparty, ownerName)) {
    const who = titleCase(message.counterparty);
    return message.direction === "in"
      ? `${money} came in from ${who} · ${when}. That looks like you. Was it your own money moving from another account, or something else?`
      : `${money} went to ${who} · ${when}. That looks like you. Was it a transfer to your own account, or something else?`;
  }
  // A last-4 match can't tell the person's own account from a stranger's, so always ask.
  const [suffix] = namedAccountSuffixes(message);
  if (suffix) {
    return message.direction === "in"
      ? `${money} came in from the account ending ${suffix} · ${when}. Was it from yourself or someone else?`
      : `${money} went to the account ending ${suffix} · ${when}. Was it to yourself or someone else?`;
  }
  const payee = classifyPayee(message.counterparty);
  if (payee.kind === "channel") {
    const network = titleCase(message.counterparty);
    return message.direction === "out"
      ? `${money} sent from MoMo to ${payee.channel} (${network}) · ${when}. These transfers don't say who received the money. Who was it to, and what for?`
      : `${money} came in from ${payee.channel} (${network}) · ${when}. Who sent it, and what was it?`;
  }
  if (message.direction === "out") {
    const to =
      message.counterparty && !/^gcb/i.test(message.counterparty)
        ? ` to ${titleCase(message.counterparty)}`
        : message.source === "gcb"
          ? " on your GCB card"
          : ` from your ${sourceName(message.source)} account`;
    return `${money}${to} · ${when}${said(message)}. What was that for?`;
  }
  const from =
    message.counterparty && !/^gcb/i.test(message.counterparty)
      ? ` from ${titleCase(message.counterparty)}`
      : message.source === "gcb"
        ? " onto your GCB card"
        : ` into your ${sourceName(message.source)} account`;
  return `${money} came in${from} · ${when}${said(message)}. What was it?`;
}

/** The sender's own note on a payment, quoted, when the text has one. */
function said(message: BankMessage): string {
  const purpose = purposeOf(message);
  return purpose ? `, marked “${purpose}”` : "";
}
