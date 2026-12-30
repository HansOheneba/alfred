import { describe, expect, it, vi } from "vitest";

import { clientTurnUpdateId, MemoryMessageLog, type ChatMessageRecord } from "@/lib/accounts/messages";
import { paymentReplyContext, toThreadMessage } from "@/lib/accounts/thread";
import { chatChoiceSchema, chatTextSchema } from "@/lib/accounts/chat-request";
import type { InterpretRequest } from "@/lib/ai/model";
import { applyResolved, chooseLabel, currentQuestion, waitingPayments } from "@/lib/bank/reply";
import { applyLabel } from "@/lib/bank/ingest";
import { MemoryBankStore, type BankMessage, type NewBankMessage } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { AiError } from "@/lib/errors";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { MemoryLoanStore, loanBalances } from "@/lib/finance/loans";
import type { FinanceAction, InterpretedAction } from "@/lib/finance/schemas";
import { handleProfileTurn, openChoices, type StudioDeps } from "@/lib/studio/handle";
import { expense, profile } from "./helpers";

const NOW = new Date("2026-11-03T12:00:00.000Z");

vi.mock("@/lib/money/convert", () => ({ ratesInto: async (target: string, sources: string[]) => Object.fromEntries(sources.filter(code => code !== target).map(code => [code, 12])) }));

function setup(reply?: (request: InterpretRequest) => InterpretedAction | Promise<InterpretedAction>) {
  const owner = profile(42);
  const bank = new MemoryBankStore();
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  const interpret = vi.fn(async (request: InterpretRequest): Promise<InterpretedAction> => reply
    ? reply(request)
    : ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category: "Business", description: "freelance work" }] }));
  let sequence = 0;
  let cards = 0;
  const deps: StudioDeps = {
    settings: {
      ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto",
    },
    bank, store, messages, interpret, now: () => NOW,
    createId: () => `7a1b2c3d-4444-4444-8444-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => ++cards === 1 ? "synthetic-payment-reply" : `synthetic-payment-reply-${cards}`,
  };
  const ingest = { bank, ledger: store, now: NOW, createId: deps.createId };
  async function payment(index: number, overrides: Partial<NewBankMessage> = {}): Promise<BankMessage> {
    return (await bank.insertMessage({
      ownerId: owner.profileId, source: "mtn", channel: "mac", externalId: `fictional-${index}`,
      direction: "in", kind: "payment", amount: "125.00", fee: "0.00", currency: "GHS",
      counterparty: `FICTIONAL PERSON ${index}`, balance: null,
      occurredAt: new Date(NOW.getTime() - 60_000 * (100 - index)).toISOString(),
      status: "needs_label", raw: `Fictional provider fixture ${index}`, textHash: `fixture-${index}`, ...overrides,
    }))!;
  }
  async function notice(message: BankMessage, requiresPurpose = true): Promise<ChatMessageRecord> {
    return messages.append({ ownerId: owner.profileId, role: "assistant", channel: "web",
      body: "FICTIONAL PRIVATE NOTICE BODY — must not become extra model history",
      clientId: `payment-notice-${message.id}`, intent: "automation:incoming-payment",
      paymentNotice: { bankMessageId: message.id, requiresPurpose },
    });
  }
  return { owner, bank, store, messages, interpret, deps, ingest, payment, notice };
}

const ASKS_ABOUT_OLDER = /^Before I log .+: the Fictional older lunch GH₵9\.00 card is still open\. Save it or drop it\?$/;

async function dropOlder(state: ReturnType<typeof setup>, clientId: string) {
  const dropped = await handleProfileTurn(state.owner, { text: "no", clientId, replyToPayment: null }, state.deps);
  expect(dropped.text).toMatch(/^Dropped Fictional older lunch GH₵9\.00\. Nothing was saved from it\.\n\n/);
  expect(dropped.actionId).toBeTruthy();
  return dropped;
}

async function olderConfirmation(state: ReturnType<typeof setup>) {
  await state.store.appendPendingAction({ actionId: "older-confirmation", userId: state.owner.profileId, chatId: "0",
    actionType: "create_transaction", status: "pending", createdAt: new Date(NOW.getTime() - 60_000).toISOString(),
    expiresAt: new Date(NOW.getTime() + 60_000).toISOString(),
    payloadJson: JSON.stringify({ type: "create_transaction", originUpdateId: "123", transactions: [{
      transactionType: "expense", amount: "9.00", currency: "GHS", category: "Food", description: "Fictional older lunch",
      date: "2026-11-03", paymentMethod: "", notes: "",
    }] }),
  });
}

describe("replying to a proactive payment-purpose question", () => {
  it("shows only the exact notice's answer buttons without marking it asked or writing finances", async () => {
    const state = setup();
    const older = await state.payment(1);
    const target = await state.payment(2);
    await state.bank.updateMessage(state.owner.profileId, older.id, { askedAt: NOW.toISOString() });
    const last = await state.notice(target);
    const before = await state.bank.listMessages(state.owner.profileId);
    const choices = await openChoices(state.owner, state.deps, last);
    expect(choices.flat().length).toBeGreaterThan(0);
    expect(choices.flat().filter(choice => choice.choice).every(choice => choice.choice!.includes(target.id))).toBe(true);
    expect((await currentQuestion(state.ingest, state.owner))?.message.id).toBe(older.id);
    expect(await state.bank.listMessages(state.owner.profileId)).toEqual(before);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect(state.interpret).not.toHaveBeenCalled();
  });

  it("includes the exact notice beyond forty older waiting rows in a bounded context", async () => {
    const state = setup();
    const all = [];
    for (let index = 0; index < 45; index++) all.push(await state.payment(index));
    const target = all.at(-1)!;
    const waiting = await waitingPayments(state.ingest, state.owner, { currentMessageId: target.id });
    expect(waiting?.listed).toHaveLength(40);
    expect(waiting?.current?.id).toBe(target.id);
    expect(waiting?.currentNumber).toBe(40);
    expect(waiting?.listed[waiting.currentNumber - 1]?.id).toBe(target.id);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.askedAt).toBeNull();
  });

  it("files an explicit purpose for exactly that payment once and excludes the private notice from model history", async () => {
    const state = setup();
    const older = await state.payment(1);
    const target = await state.payment(2);
    await state.bank.updateMessage(state.owner.profileId, older.id, { askedAt: NOW.toISOString() });
    await state.notice(target);
    const input = { text: "It was for freelance work", clientId: "purpose-clear-answer-01" };
    const first = await handleProfileTurn(state.owner, input, state.deps);
    const replay = await handleProfileTurn(state.owner, input, state.deps);
    const request = state.interpret.mock.calls[0][0];
    expect(request.waiting?.current).toBe(2);
    expect(request.waiting?.lines[1]).toContain("Fictional Person 2");
    expect(JSON.stringify(request.history)).not.toContain("FICTIONAL PRIVATE NOTICE BODY");
    expect(JSON.stringify(request.open)).not.toContain("FICTIONAL PRIVATE NOTICE BODY");
    expect(request.open?.join(" ")).toContain("waiting payment 2");
    expect(state.interpret).toHaveBeenCalledTimes(1);
    expect(first.text).toContain("Business");
    expect(replay.text).toBe(first.text);
    expect(first.ledgerChanged).toBe(true);
    expect(replay.ledgerChanged).toBe(true);
    expect(first.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: false });
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ category: "Business", description: "freelance work", amount: "125.00" }]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("recorded");
    expect((await state.bank.getMessage(state.owner.profileId, older.id))?.status).toBe("needs_label");
    expect(await state.messages.listByClientId(state.owner.profileId, input.clientId)).toHaveLength(2);
    expect((await state.messages.listByClientId(state.owner.profileId, input.clientId)).find(message => message.role === "user")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: true });
  });

  it.each(["yes", "no idea", "not sure", "maybe", "maybe salary?", "maybe it was salary", "not sure if gift or loan", "probably gift or salary", "I think", "thanks"])("keeps a vague reply (%s) open without letting a resolver guess", async text => {
    const state = setup();
    const target = await state.payment(1);
    await olderConfirmation(state);
    await state.notice(target);
    const first = await handleProfileTurn(state.owner, { text, clientId: `unclear-answer-${text.replaceAll(" ", "-")}` }, state.deps);
    expect(first.ledgerChanged).toBe(false);
    expect(first.text).toContain("leave this uncategorised");
    expect(first.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: true });
    expect(first.choices?.flat().filter(choice => choice.choice).every(choice => choice.choice!.includes(target.id))).toBe(true);
    expect(state.interpret).not.toHaveBeenCalled();
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.askedAt).toBeNull();
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
  });

  it.each([
    ["I think it was a gift", "Gift", "gift"],
    ["probably freelance work", "Business", "freelance work"],
    ["I think it was salary", "Salary", "salary"],
  ])("accepts a clear single purpose despite a declarative hedge (%s)", async (text, category, description) => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category, description }] }));
    const older = await state.payment(1);
    const target = await state.payment(2);
    await olderConfirmation(state);
    await state.notice(target);
    const input = { text, clientId: `clear-hedged-${category}` };
    const first = await handleProfileTurn(state.owner, input, state.deps);
    const replay = await handleProfileTurn(state.owner, input, state.deps);
    expect(first.ledgerChanged).toBe(true);
    expect(replay.text).toBe(first.text);
    expect(first.text).toContain(`under ${category}`);
    expect(first.text).not.toMatch(/received|settled|verified/i);
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ category, description }]);
    expect((await state.bank.getMessage(state.owner.profileId, older.id))?.status).toBe("needs_label");
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("recorded");
    expect(state.bank.rules.size).toBe(0);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
    expect(state.interpret).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["I think it was a gift", "Business", "freelance work"],
    ["I think it was a gift", "Gift", "birthday gift"],
    ["probably freelance work", "Salary", "salary"],
    ["probably freelance work", "Business", "website development"],
    ["It was for freelance work", "Gift", "gift"],
    ["It was a nice message", "Gift", "gift"],
  ])("rejects a model purpose or detail absent from the person's reply (%s / %s / %s)", async (text, category, description) => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category, description }] }));
    const target = await state.payment(1);
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text, clientId: `ungrounded-purpose-${category}-${description.replaceAll(" ", "-")}` }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    if (result.actionId) expect(result.text).not.toContain(`(${description})`);
    else expect(result.text).toContain("haven't changed this payment");
    expect(result.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: true });
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
    expect(state.bank.rules.size).toBe(0);
  });

  it("allows formatting a clear purpose with this alert's known sender, but no invented purpose", async () => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category: "Gift", description: "Gift from Fictional Person 1" }] }));
    const target = await state.payment(1);
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "I think it was a gift", clientId: "grounded-purpose-known-sender" }, state.deps);
    expect(result.ledgerChanged).toBe(true);
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ category: "Gift", description: "Gift from Fictional Person 1" }]);
  });

  it.each([["thanks", "You're welcome."], ["ok", "Got it."], ["okay!", "Got it."]])("naturally acknowledges %s after a non-question notice without touching old actions", async (text, expected) => {
    const state = setup(() => { throw new Error("A social acknowledgement must not call a model"); });
    const older = await state.payment(1);
    await state.bank.updateMessage(state.owner.profileId, older.id, { askedAt: NOW.toISOString() });
    const target = await state.payment(2, { status: "recorded" });
    await olderConfirmation(state);
    const last = await state.notice(target, false);
    const first = await handleProfileTurn(state.owner, { text, clientId: `social-known-${text.replaceAll("!", "")}`, replyToPayment: last.paymentNotice }, state.deps);
    expect(first.text).toBe(expected);
    expect(first.ledgerChanged).toBe(false);
    expect(first.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: false });
    const yes = await handleProfileTurn(state.owner, { text: "yes", clientId: `social-known-yes-${text.replaceAll("!", "")}` }, state.deps);
    expect(yes.text).toBe("Got it.");
    expect(yes.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
    expect((await state.bank.getMessage(state.owner.profileId, older.id))?.status).toBe("needs_label");
    expect(state.interpret).not.toHaveBeenCalled();
  });

  it.each(["school fees from dad", "my sister's wedding contribution"])("asks for financial type without losing a clear contextual purpose (%s)", async purpose => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category: "Gift", description: request.text }] }));
    const other = await state.payment(1);
    const target = await state.payment(2);
    await state.notice(target);
    const first = await handleProfileTurn(state.owner, { text: purpose, clientId: `context-purpose-${purpose.startsWith("school") ? "school" : "wedding"}` }, state.deps);
    expect(first.ledgerChanged).toBe(false);
    expect(first.text).toContain(`You said “${purpose}”`);
    expect(first.text).toContain("Was it a gift, a repayment, your own money");
    expect(first.text).not.toContain("What was it?");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    const second = await handleProfileTurn(state.owner, { text: "Gift", clientId: `context-classify-${purpose.startsWith("school") ? "school" : "wedding"}` }, state.deps);
    expect(second.ledgerChanged).toBe(true);
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ category: "Gift", description: purpose }]);
    expect((await state.bank.getMessage(state.owner.profileId, other.id))?.status).toBe("needs_label");
    expect(state.bank.rules.size).toBe(0);
    const classifyRequest = state.interpret.mock.calls[1][0];
    expect(classifyRequest.text).toBe("Gift");
    expect(JSON.stringify(classifyRequest.history)).not.toContain(purpose);
    expect(JSON.stringify(classifyRequest.open)).toContain(`Earlier about this payment they said: \\"${purpose}\\"`);
  });

  it("does not recover purpose details from another payment's private reply", async () => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category: "Gift", description: "gift" }] }));
    const other = await state.payment(1);
    const target = await state.payment(2);
    await state.messages.append({ ownerId: state.owner.profileId, role: "user", channel: "web", body: "school fees from dad", paymentNotice: { bankMessageId: other.id, requiresPurpose: true } });
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "Gift", clientId: "context-no-other-payment-detail" }, state.deps);
    expect(result.ledgerChanged).toBe(true);
    expect((await state.store.listTransactions(state.owner.profileId))[0].description).toBe("gift");
  });

  it.each([
    ["I spent 30 on lunch", "30.00", "GHS", "lunch"],
    ["I spent thirty on lunch", "30.00", "GHS", "lunch"],
    ["I just spent GHS 30.50 on lunch", "30.50", "GHS", "lunch"],
    ["I spent 30 USD on transport", "360.00", "GHS", "transport"],
  ])("accepts a narrowly grounded independent expense after a closed notice (%s)", async (text, amount, currency, description) => {
    const state = setup(() => { throw new Error("The grounded new-expense request must not need a model"); });
    const target = await state.payment(1, { status: "recorded" });
    await olderConfirmation(state);
    const notice = await state.notice(target, false);
    const input = { text, clientId: `known-new-expense-${currency}-${amount.replaceAll(".", "-")}`, replyToPayment: notice.paymentNotice };
    const pending = await handleProfileTurn(state.owner, input, state.deps);
    const replay = await handleProfileTurn(state.owner, input, state.deps);
    expect(pending.actionId).toBe("synthetic-payment-reply");
    expect(pending.text).toMatch(ASKS_ABOUT_OLDER);
    expect(pending.ledgerChanged).toBe(false);
    expect(replay.actionId).toBe(pending.actionId);
    expect(pending.messages?.find(message => message.role === "assistant")?.paymentNotice).toBeUndefined();
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.store.listPendingActions(state.owner.profileId)).filter(action => action.actionId === pending.actionId)).toHaveLength(1);
    const card = await dropOlder(state, `known-new-expense-no-${currency}-${amount.replaceAll(".", "-")}`);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    const confirmed = await handleProfileTurn(state.owner, { text: "yes", clientId: `known-new-expense-yes-${currency}-${amount.replaceAll(".", "-")}`, replyToPayment: null }, state.deps);
    expect(confirmed.ledgerChanged).toBe(true);
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ type: "expense", amount, currency, description }]);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("expired");
    expect((await state.store.getPendingAction(card.actionId!))?.status).toBe("completed");
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("recorded");
    expect(state.interpret).not.toHaveBeenCalled();
  });

  it.each(["that was salary", "I spent 30 on maybe lunch", "I spent 30 on lunch and transport", "I spent 30 on school fees"])("does not broaden the natural new-expense escape to unclear or different requests (%s)", async text => {
    const state = setup(() => ({ type: "create_transaction", explicit: true, transactions: [{ transaction_type: "income", amount: "125.00", currency: "GHS", category: "Salary", description: "Invented salary", date: "2026-11-03", payment_method: "", notes: "" }] }));
    const target = await state.payment(1, { status: "recorded" });
    await state.notice(target, false);
    const result = await handleProfileTurn(state.owner, { text, clientId: `known-no-expense-escape-${text.replaceAll(" ", "-")}` }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(result.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: false });
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect(await state.store.listPendingActions(state.owner.profileId)).toEqual([]);
  });

  it("keeps the exact target after an unclear reply, then accepts a clear purpose", async () => {
    const state = setup();
    const older = await state.payment(1);
    const target = await state.payment(2);
    await state.bank.updateMessage(state.owner.profileId, older.id, { askedAt: NOW.toISOString() });
    await state.notice(target);
    await handleProfileTurn(state.owner, { text: "not sure", clientId: "purpose-clarify-first" }, state.deps);
    await handleProfileTurn(state.owner, { text: "It was for freelance work", clientId: "purpose-clarify-second" }, state.deps);
    expect(state.interpret.mock.calls[0][0].waiting?.current).toBe(2);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("recorded");
    expect((await state.bank.getMessage(state.owner.profileId, older.id))?.status).toBe("needs_label");
  });

  it("keeps model-read alerts tentative and points to Review when reasking", async () => {
    const state = setup();
    const target = await state.payment(1, { readBy: "model", kind: "unknown" });
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "not sure", clientId: "purpose-possible-alert-reask" }, state.deps);
    expect(result.text).toContain("possible payment alert");
    expect(result.text).toContain("Review");
    expect(result.text).not.toContain("received");
    expect(result.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("uses the question actually displayed when a newer notice arrives before Send", async () => {
    const state = setup();
    const shown = await state.payment(1);
    const newer = await state.payment(2);
    const visible = await state.notice(shown);
    await state.notice(newer);
    const result = await handleProfileTurn(state.owner, { text: "It was for freelance work", clientId: "purpose-visible-question", replyToPayment: visible.paymentNotice }, state.deps);
    expect(state.interpret.mock.calls[0][0].waiting?.current).toBe(1);
    expect(result.ledgerChanged).toBe(true);
    expect((await state.bank.getMessage(state.owner.profileId, shown.id))?.status).toBe("recorded");
    expect((await state.bank.getMessage(state.owner.profileId, newer.id))?.status).toBe("needs_label");
  });

  it("keeps the original saved reply reference on a refreshed failed retry", async () => {
    const state = setup();
    const original = await state.payment(1);
    const newer = await state.payment(2);
    const originalNotice = await state.notice(original);
    const clientId = "purpose-refresh-original-reference";
    await state.messages.append({ ownerId: state.owner.profileId, role: "user", channel: "web", body: "freelance work", clientId, paymentNotice: originalNotice.paymentNotice });
    const newerNotice = await state.notice(newer);
    await handleProfileTurn(state.owner, { text: "freelance work", clientId, replyToPayment: newerNotice.paymentNotice }, state.deps);
    expect(state.interpret.mock.calls[0][0].waiting?.current).toBe(1);
    expect((await state.bank.getMessage(state.owner.profileId, original.id))?.status).toBe("recorded");
    expect((await state.bank.getMessage(state.owner.profileId, newer.id))?.status).toBe("needs_label");
  });

  it("does not bind an unseen newly arrived notice when the client explicitly sends null", async () => {
    const state = setup(() => ({ type: "label_payments", answers: [{ items: [1], action: "category", category: "Business", description: "freelance work" }] }));
    const target = await state.payment(1);
    await olderConfirmation(state);
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "freelance work", clientId: "purpose-unseen-null", replyToPayment: null }, state.deps);
    expect(state.interpret.mock.calls[0][0].waiting?.current).toBe(0);
    expect(result.ledgerChanged).toBe(false);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
    expect(result.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: false });
  });

  it("does not add a new payment binding to an originally unbound saved retry", async () => {
    const state = setup(() => ({ type: "label_payments", answers: [{ items: [1], action: "category", category: "Business", description: "freelance work" }] }));
    const clientId = "purpose-refresh-original-null";
    await state.messages.append({ ownerId: state.owner.profileId, role: "user", channel: "web", body: "freelance work", clientId });
    const target = await state.payment(1);
    const latest = await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "freelance work", clientId, replyToPayment: latest.paymentNotice }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(state.interpret.mock.calls[0][0].waiting?.current).toBe(0);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("preserves an ordinary bank question when explicit null means no automation notice was displayed", async () => {
    const state = setup();
    const target = await state.payment(1);
    await state.bank.updateMessage(state.owner.profileId, target.id, { askedAt: NOW.toISOString() });
    await state.messages.append({ ownerId: state.owner.profileId, role: "assistant", channel: "web", body: "What was this payment for?", intent: "bank:label" });
    const result = await handleProfileTurn(state.owner, { text: "freelance work", clientId: "purpose-ordinary-null", replyToPayment: null }, state.deps);
    expect(result.ledgerChanged).toBe(true);
    expect(state.interpret.mock.calls[0][0].waiting?.current).toBe(1);
  });

  it("starts an explicit independent topic without targeting old payments, confirmations, or chat history", async () => {
    const state = setup(() => ({ type: "create_transaction", explicit: true, transactions: [{
      transaction_type: "expense", amount: "9.00", currency: "GHS", category: "Food", description: "Fictional new lunch", date: "2026-11-03", payment_method: "Cash", notes: "",
    }] }));
    const target = await state.payment(1);
    await state.bank.updateMessage(state.owner.profileId, target.id, { askedAt: NOW.toISOString() });
    await olderConfirmation(state);
    await state.notice(target);
    const input = { text: "Log a new cash expense of 9 for lunch", clientId: "purpose-new-topic-expense", replyToPayment: null, newTopic: true };
    const first = await handleProfileTurn(state.owner, input, state.deps);
    const replay = await handleProfileTurn(state.owner, input, state.deps);
    const request = state.interpret.mock.calls[0][0];
    expect(request.waiting).toBeNull();
    expect(request.open).toEqual([]);
    expect(request.history).toEqual([]);
    expect(first.text).toMatch(ASKS_ABOUT_OLDER);
    expect(first.ledgerChanged).toBe(false);
    expect(replay.actionId).toBe(first.actionId);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    await dropOlder(state, "purpose-new-topic-drop-older");
    const yes = await handleProfileTurn(state.owner, { text: "yes", clientId: "purpose-new-topic-yes", replyToPayment: null }, state.deps);
    expect(yes.ledgerChanged).toBe(true);
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ description: "Fictional new lunch", amount: "9.00" }]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("expired");
    expect(first.messages?.find(message => message.role === "user")?.newTopic).toBe(true);
    expect(first.messages?.find(message => message.role === "assistant")?.paymentNotice).toBeUndefined();
    expect(state.interpret).toHaveBeenCalledTimes(1);
  });

  it("preserves a saved new-topic gesture across a refreshed retry after a new alert", async () => {
    const state = setup(() => ({ type: "create_transaction", explicit: true, transactions: [{
      transaction_type: "expense", amount: "9.00", currency: "GHS", category: "Food", description: "Fictional new lunch", date: "2026-11-03", payment_method: "Cash", notes: "",
    }] }));
    const clientId = "purpose-new-topic-saved-retry";
    await state.messages.append({ ownerId: state.owner.profileId, role: "user", channel: "web", body: "Log a new cash expense of 9 for lunch", clientId, newTopic: true });
    const target = await state.payment(1);
    const latest = await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "Log a new cash expense of 9 for lunch", clientId, replyToPayment: latest.paymentNotice }, state.deps);
    expect(state.interpret.mock.calls[0][0].waiting).toBeNull();
    expect(result.actionId).toBeTruthy();
    expect(result.text).toMatch(/^Save this\?/);
    expect(result.ledgerChanged).toBe(false);
    const yes = await handleProfileTurn(state.owner, { text: "yes", clientId: "purpose-new-topic-saved-retry-yes", replyToPayment: null }, state.deps);
    expect(yes.ledgerChanged).toBe(true);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
  });

  it("confirms only a new topic's new pending expense after labelling a notice", async () => {
    let requests = 0;
    const state = setup(request => ++requests === 1
      ? { type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category: "Business", description: "freelance work" }] }
      : { type: "create_transaction", explicit: false, transactions: [{
        transaction_type: "expense", amount: "9.00", currency: "GHS", category: "Food", description: "Fictional new lunch", date: "2026-11-03", payment_method: "Cash", notes: "",
      }] });
    const target = await state.payment(1);
    await olderConfirmation(state);
    await state.notice(target);
    await handleProfileTurn(state.owner, { text: "freelance work", clientId: "purpose-then-new-topic-label" }, state.deps);
    const pending = await handleProfileTurn(state.owner, { text: "I spent some cash on lunch", clientId: "purpose-then-new-topic-pending", newTopic: true, replyToPayment: null }, state.deps);
    expect(pending.actionId).toBe("synthetic-payment-reply");
    expect(pending.text).toMatch(ASKS_ABOUT_OLDER);
    expect(pending.ledgerChanged).toBe(false);
    const card = await dropOlder(state, "purpose-drop-older-new-topic");
    const confirmed = await handleProfileTurn(state.owner, { text: "yes", clientId: "purpose-confirm-new-topic", replyToPayment: null }, state.deps);
    expect(confirmed.ledgerChanged).toBe(true);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(2);
    expect((await state.store.listTransactions(state.owner.profileId)).filter(item => item.type === "expense")).toMatchObject([{ description: "Fictional new lunch", amount: "9.00" }]);
    expect((await state.store.getPendingAction(card.actionId!))?.status).toBe("completed");
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("expired");
    expect(state.interpret).toHaveBeenCalledTimes(2);
  });

  it("does not let undo after a new notice reverse an unrelated previous label batch", async () => {
    const state = setup();
    const filed = await state.payment(1, { status: "recorded" });
    const transaction = await state.store.appendTransaction(expense());
    await state.bank.saveUndo(state.owner.profileId, [{ messageId: filed.id, previous: { status: "needs_label", kind: "payment" }, transactionIds: [transaction.transactionId] }]);
    const target = await state.payment(2);
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "undo", clientId: "purpose-no-unrelated-undo" }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(result.text).toContain("haven't undone anything");
    expect((await state.store.listTransactions(state.owner.profileId))[0].status).toBe("active");
    expect((await state.bank.getMessage(state.owner.profileId, filed.id))?.status).toBe("recorded");
    expect(await state.bank.peekUndo(state.owner.profileId, new Date(NOW.getTime() - 30 * 60_000))).not.toBeNull();
    expect(state.interpret).not.toHaveBeenCalled();
  });

  it.each(["known", "foreign", "stale"] as const)("never substitutes a newer question for an explicit %s displayed reference", async kind => {
    const state = setup(() => ({ type: "label_payments", answers: [{ items: [1], action: "category", category: "Business", description: "freelance work" }] }));
    const current = await state.payment(1);
    const shown = await state.payment(2, kind === "foreign" ? { ownerId: "77" } : {});
    if (kind === "stale") await state.bank.updateMessage(state.owner.profileId, shown.id, { status: "recorded" });
    await state.notice(current);
    const result = await handleProfileTurn(state.owner, { text: "freelance work", clientId: `purpose-displayed-${kind}`,
      replyToPayment: { bankMessageId: shown.id, requiresPurpose: kind !== "known" },
    }, state.deps);
    expect(state.interpret.mock.calls[0][0].waiting?.current).toBe(0);
    expect(result.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, current.id))?.status).toBe("needs_label");
  });

  it("does not learn a permanent rule or file other payments from the same person", async () => {
    const state = setup();
    const other = await state.payment(1, { counterparty: "FICTIONAL SAME PAYER", amount: "70.00" });
    const target = await state.payment(2, { counterparty: "FICTIONAL SAME PAYER" });
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "freelance work", clientId: "purpose-only-one-same-payer" }, state.deps);
    expect(result.text).not.toContain("from now on");
    expect(state.bank.rules.size).toBe(0);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
    expect((await state.bank.getMessage(state.owner.profileId, other.id))?.status).toBe("needs_label");
  });

  it("accepts only a bounded explicit displayed-payment reference in text requests", () => {
    const valid = { text: "freelance work", clientId: "purpose-schema-fixture", replyToPayment: { bankMessageId: "00000000-0000-4000-9000-000000000001", requiresPurpose: true } };
    expect(chatTextSchema.safeParse(valid).success).toBe(true);
    expect(chatTextSchema.safeParse({ ...valid, replyToPayment: null }).success).toBe(true);
    expect(chatTextSchema.safeParse({ ...valid, newTopic: true }).success).toBe(true);
    expect(chatTextSchema.safeParse({ ...valid, newTopic: "yes" }).success).toBe(false);
    expect(chatTextSchema.safeParse({ ...valid, replyToPayment: { ...valid.replyToPayment, bankMessageId: "not-an-id" } }).success).toBe(false);
    expect(chatTextSchema.safeParse({ ...valid, replyToPayment: { ...valid.replyToPayment, requiresPurpose: "true" } }).success).toBe(false);
    expect(chatTextSchema.safeParse({ ...valid, replyToPayment: { ...valid.replyToPayment, ownerId: "77" } }).success).toBe(false);
    expect(chatChoiceSchema.safeParse({ choice: `b:${valid.replyToPayment.bankMessageId}:c1`, clientId: valid.clientId, replyToPayment: valid.replyToPayment }).success).toBe(true);
  });

  it("files a displayed notice's tapped category once without learning or touching the same payer's other payments", async () => {
    const state = setup();
    const other = await state.payment(1, { counterparty: "FICTIONAL SAME PAYER" });
    const target = await state.payment(2, { counterparty: "FICTIONAL SAME PAYER" });
    const visible = await state.notice(target);
    const gift = (await openChoices(state.owner, state.deps, visible)).flat().find(choice => choice.label === "Gift")!;
    await state.notice(other);
    const input = { choice: gift.choice!, clientId: "purpose-choice-exact-once", replyToPayment: visible.paymentNotice };
    const first = await handleProfileTurn(state.owner, input, state.deps);
    const replay = await handleProfileTurn(state.owner, input, state.deps);
    expect(first.ledgerChanged).toBe(true);
    expect(replay.text).toBe(first.text);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("recorded");
    expect((await state.bank.getMessage(state.owner.profileId, other.id))?.status).toBe("needs_label");
    expect(state.bank.rules.size).toBe(0);
    expect(state.interpret).not.toHaveBeenCalled();
  });

  it.each(["mismatched", "known", "foreign", "stale"] as const)("rejects a %s displayed payment choice without changing finances", async kind => {
    const state = setup();
    const target = await state.payment(1);
    const other = await state.payment(2, kind === "foreign" ? { ownerId: "77" } : {});
    if (kind === "stale") await state.bank.updateMessage(state.owner.profileId, other.id, { status: "recorded" });
    const visible = await state.notice(kind === "mismatched" || kind === "known" ? target : other, kind !== "known");
    const id = kind === "mismatched" ? other.id : visible.paymentNotice!.bankMessageId;
    const before = await state.bank.listMessages(state.owner.profileId);
    const result = await handleProfileTurn(state.owner, { choice: `b:${id}:c1`, clientId: `purpose-choice-${kind}`, replyToPayment: visible.paymentNotice }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect(await state.bank.listMessages(state.owner.profileId)).toEqual(before);
    expect(state.bank.rules.size).toBe(0);
    expect(state.interpret).not.toHaveBeenCalled();
  });

  it("rejects a choice from an unseen new notice when the displayed binding is explicitly null", async () => {
    const state = setup();
    const target = await state.payment(1);
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { choice: `b:${target.id}:c1`, clientId: "purpose-choice-unseen-null", replyToPayment: null }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
  });

  it("rejects a model's different payment for an otherwise bare purpose reply", async () => {
    const state = setup(() => ({ type: "label_payments", answers: [{ items: [1], action: "category", category: "Business", description: "freelance work" }] }));
    const older = await state.payment(1);
    const target = await state.payment(2);
    await state.bank.updateMessage(state.owner.profileId, older.id, { askedAt: NOW.toISOString() });
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "freelance work", clientId: "purpose-wrong-resolver" }, state.deps);
    expect(result.text).toContain("haven't changed this payment");
    expect(result.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect(result.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: true });
  });

  it("does not mistake a repeated amount for permission to label another waiting payment", async () => {
    const state = setup(() => ({ type: "label_payments", answers: [{ items: [1], action: "category", category: "Business", description: "freelance work" }] }));
    const older = await state.payment(1);
    const target = await state.payment(2);
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "That 125 was for freelance work", clientId: "purpose-repeated-amount" }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, older.id))?.status).toBe("needs_label");
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
  });

  it.each([false, true])("does not create a duplicate income when a purpose resolver returns a new transaction (mixed=%s)", async mixed => {
    const duplicate: FinanceAction = { type: "create_transaction", explicit: true, transactions: [{
      transaction_type: "income", amount: "125.00", currency: "GHS", category: "Business", description: "freelance work", date: "2026-11-03", payment_method: "", notes: "",
    }] };
    const state = setup(request => mixed ? { type: "several", actions: [
      { type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category: "Business", description: "freelance work" }] }, duplicate,
    ] } : duplicate);
    const target = await state.payment(1);
    await state.notice(target);
    const input = { text: "It was for freelance work", clientId: `purpose-block-duplicate-${mixed}` };
    const first = await handleProfileTurn(state.owner, input, state.deps);
    const replay = await handleProfileTurn(state.owner, input, state.deps);
    expect(first.text).toContain("captured payment");
    expect(first.ledgerChanged).toBe(false);
    expect(replay.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
    expect(state.bank.rules.size).toBe(0);
    expect(first.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: true });
    expect(state.interpret).toHaveBeenCalledTimes(1);
  });

  it.each(["known", "settled", "foreign", "missing"] as const)("blocks a model-created income even when a %s notice has no open current payment", async kind => {
    const state = setup(() => ({ type: "create_transaction", explicit: true, transactions: [{
      transaction_type: "income", amount: "125.00", currency: "GHS", category: "Salary", description: "Fictional salary", date: "2026-11-03", payment_method: "", notes: "",
    }] }));
    const target = await state.payment(1, kind === "foreign" ? { ownerId: "77" } : {});
    if (kind === "settled") await state.bank.updateMessage(state.owner.profileId, target.id, { status: "recorded" });
    const last = await state.notice(kind === "missing" ? { ...target, id: "00000000-0000-4000-9000-999999999999" } : target, kind !== "known");
    const result = await handleProfileTurn(state.owner, { text: "That was salary", clientId: `purpose-closed-create-${kind}`, replyToPayment: last.paymentNotice }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(result.text).toContain("Nothing was changed");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect(await state.store.listPendingActions(state.owner.profileId)).toEqual([]);
  });

  it("does not turn a purpose answer into a model-guessed budget write", async () => {
    const state = setup(() => ({ type: "set_budget", category: "Food", amount: "125.00", currency: "GHS", period: "2026-11" }));
    const target = await state.payment(1);
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "It was for food", clientId: "purpose-block-budget-guess" }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(await state.store.listBudgets(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
  });

  it("keeps a settled acknowledgement bound and cannot confirm an older action with a later yes", async () => {
    const state = setup();
    const target = await state.payment(1);
    await olderConfirmation(state);
    await state.notice(target);
    const filed = await handleProfileTurn(state.owner, { text: "freelance work", clientId: "purpose-settled-ack" }, state.deps);
    const ack = filed.messages?.find(message => message.role === "assistant");
    expect(ack?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: false });
    expect(filed.choices).toEqual([]);
    const yes = await handleProfileTurn(state.owner, { text: "yes", clientId: "purpose-after-ack-yes", replyToPayment: ack?.paymentNotice }, state.deps);
    expect(yes.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
  });

  it.each(["known", "settled", "foreign", "missing"] as const)("never falls back to an older payment or confirmation for a %s notice", async kind => {
    const state = setup(() => ({ type: "label_payments", answers: [{ items: [1], action: "category", category: "Business", description: "freelance work" }] }));
    const older = await state.payment(1);
    const target = await state.payment(2, kind === "foreign" ? { ownerId: "77" } : {});
    if (kind === "settled") await state.bank.updateMessage(state.owner.profileId, target.id, { status: "recorded" });
    await state.bank.updateMessage(state.owner.profileId, older.id, { askedAt: NOW.toISOString() });
    await olderConfirmation(state);
    const last = await state.notice(kind === "missing" ? { ...target, id: "00000000-0000-4000-9000-999999999999" } : target, kind !== "known");
    expect(await openChoices(state.owner, state.deps, last)).toEqual([]);
    const vague = await handleProfileTurn(state.owner, { text: "yes", clientId: `purpose-${kind}-yes` }, state.deps);
    expect(vague.ledgerChanged).toBe(false);
    const named = await handleProfileTurn(state.owner, { text: "freelance work", clientId: `purpose-${kind}-reply` }, state.deps);
    expect(named.ledgerChanged).toBe(false);
    expect(state.interpret.mock.calls[0][0].waiting?.current).toBe(0);
    expect(state.interpret.mock.calls[0][0].open?.join(" ")).not.toContain("still open");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
    expect((await state.bank.getMessage(state.owner.profileId, older.id))?.status).toBe("needs_label");
  });

  it("does not expose recently filed correction targets when a notice has no open question", async () => {
    const state = setup();
    const filed = await state.payment(1, { status: "recorded" });
    await state.bank.saveUndo(state.owner.profileId, [{ messageId: filed.id, previous: { status: "needs_label", kind: "payment" }, transactionIds: [] }]);
    expect(await waitingPayments(state.ingest, state.owner)).not.toBeNull();
    expect(await waitingPayments(state.ingest, state.owner, { currentMessageId: null })).toBeNull();
  });

  it("retains the exact question through an outage without adding a financial write", async () => {
    let calls = 0;
    const state = setup(request => {
      if (++calls === 1) throw new AiError("unavailable", "Fictional model outage");
      return { type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category: "Business", description: "freelance work" }] };
    });
    const older = await state.payment(1);
    const target = await state.payment(2);
    await state.bank.updateMessage(state.owner.profileId, older.id, { askedAt: NOW.toISOString() });
    await state.notice(target);
    const outage = await handleProfileTurn(state.owner, { text: "freelance work", clientId: "purpose-outage-first" }, state.deps);
    expect(outage.ledgerChanged).toBe(false);
    expect(outage.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: target.id, requiresPurpose: true });
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    const next = await handleProfileTurn(state.owner, { text: "freelance work", clientId: "purpose-outage-second" }, state.deps);
    expect(next.ledgerChanged).toBe(true);
    expect(state.interpret.mock.calls[1][0].waiting?.current).toBe(2);
    expect((await state.bank.getMessage(state.owner.profileId, older.id))?.status).toBe("needs_label");
  });
});

describe("leaving a closed payment notice", () => {
  const expenseAction = (amount = "30.00", category = "Food", description = "lunch"): FinanceAction => ({ type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount, currency: "GHS", category, description, date: "2026-11-03", payment_method: "", notes: "" }] });
  const budgetAction: FinanceAction = { type: "set_budget", amount: "500.00", currency: "GHS", category: "Food", period: "2026-11" };

  it.each([["spent 30 on lunch", "30.00", "Food", "lunch"], ["lunch 30", "30.00", "Food", "lunch"], ["paid 50 for an uber", "50.00", "Transport", "uber"]])("confirms an ordinary independent expense (%s) then continues normally", async (text, amount, category, description) => {
    let calls = 0;
    const state = setup(() => ++calls === 1 ? expenseAction(amount, category, description) : { type: "chat", message: "Hello. How can I help?", topic: "other" });
    const target = await state.payment(1, { status: "recorded" });
    await olderConfirmation(state);
    const notice = await state.notice(target, false);
    const pending = await handleProfileTurn(state.owner, { text, clientId: "ordinary-expense-request", replyToPayment: notice.paymentNotice }, state.deps);
    expect(pending.actionId).toBe("synthetic-payment-reply");
    expect(pending.text).toMatch(ASKS_ABOUT_OLDER);
    expect(pending.messages?.find(row => row.role === "assistant")).toMatchObject({ newTopic: true, paymentNotice: undefined });
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    await dropOlder(state, "ordinary-expense-drop-older");
    const yes = await handleProfileTurn(state.owner, { text: "yes", clientId: "ordinary-expense-confirm", replyToPayment: null }, state.deps);
    expect(yes.ledgerChanged).toBe(true);
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ type: "expense", amount, category, description }]);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("expired");
    const followup = await handleProfileTurn(state.owner, { text: "hello", clientId: "ordinary-expense-followup", replyToPayment: null }, state.deps);
    expect(followup.text).toContain("Hello");
    expect(followup.messages?.find(row => row.role === "assistant")?.paymentNotice).toBeUndefined();
    expect(state.interpret.mock.calls[1][0].open?.join(" ")).not.toContain("still open");
  });

  it("saves the new budget straight away and leaves the older confirmation alone", async () => {
    const state = setup(() => budgetAction);
    const target = await state.payment(1, { status: "recorded" });
    await olderConfirmation(state);
    const notice = await state.notice(target, false);
    const saved = await handleProfileTurn(state.owner, { text: "set my food budget to 500", clientId: "ordinary-budget-request", replyToPayment: notice.paymentNotice }, state.deps);
    expect(saved.actionId).toBeUndefined();
    expect(saved.ledgerChanged).toBe(true);
    expect(await state.store.listBudgets(state.owner.profileId)).toMatchObject([{ category: "Food", amount: "500.00" }]);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
  });

  it.each(["hello", "weather"])("drops closed focus after safe %s but never revives an older confirmation", async text => {
    let calls = 0;
    const state = setup(() => ++calls === 1 ? { type: "chat", message: "Hello. Would you like to chat?", topic: "other" } : { type: "answer_confirmation", decision: "confirm" });
    const target = await state.payment(1, { status: "recorded" });
    await olderConfirmation(state);
    const notice = await state.notice(target, false);
    const reply = await handleProfileTurn(state.owner, { text, clientId: `safe-boundary-${text}`, replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.messages?.find(row => row.role === "assistant")).toMatchObject({ newTopic: true, paymentNotice: undefined });
    const yes = await handleProfileTurn(state.owner, { text: "yes", clientId: `safe-boundary-yes-${text}`, replyToPayment: null }, state.deps);
    expect(yes.ledgerChanged).toBe(false);
    expect(yes.text).toContain("nothing waiting for a yes or no");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
    expect(state.interpret.mock.calls[1][0].open?.join(" ")).not.toContain("still open");
  });

  it.each([null, "bad!client"])("fails closed when a boundary's supposed confirmation client is %s", async clientId => {
    const state = setup(() => ({ type: "answer_confirmation", decision: "confirm" }));
    await olderConfirmation(state);
    await state.messages.append({ ownerId: state.owner.profileId, role: "assistant", body: "Confirm or cancel.", channel: "web", clientId, intent: "create_transaction", newTopic: true });
    const result = await handleProfileTurn(state.owner, { text: "yes", clientId: "boundary-malformed-confirm", replyToPayment: null }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it.each([false, true])("matches a combined confirmation by origin/type and refuses ambiguity (ambiguous=%s)", async ambiguous => {
    const state = setup(() => ({ type: "answer_confirmation", decision: "confirm" }));
    await olderConfirmation(state);
    const clientId = "combined-boundary-turn";
    const originUpdateId = String(clientTurnUpdateId(clientId));
    await state.store.appendPendingAction({ actionId: "combined-budget-action", userId: state.owner.profileId, chatId: "0", actionType: "set_budget", status: "pending", createdAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 60_000).toISOString(), payloadJson: JSON.stringify({ type: "set_budget", originUpdateId, category: "Food", amount: "500.00", currency: "GHS", period: "2026-11" }) });
    if (ambiguous) await state.store.appendPendingAction({ actionId: "combined-second-action", userId: state.owner.profileId, chatId: "0", actionType: "create_transaction", status: "pending", createdAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 60_000).toISOString(), payloadJson: JSON.stringify({ type: "create_transaction", originUpdateId, transactions: [] }) });
    await state.messages.append({ ownerId: state.owner.profileId, role: "assistant", body: "Confirm or cancel.", channel: "web", clientId, intent: ambiguous ? "set_budget+create_transaction" : "set_budget+help", newTopic: true });
    const result = await handleProfileTurn(state.owner, { text: "yes", clientId: "combined-boundary-confirm", replyToPayment: null }, state.deps);
    expect(result.ledgerChanged).toBe(!ambiguous);
    expect(await state.store.listBudgets(state.owner.profileId)).toHaveLength(ambiguous ? 0 : 1);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
  });

  it.each(["invented expense", "invented budget", "wrong amount", "mixed income", "unrelated delete"])("keeps the barrier when the model proposes an %s", async kind => {
    const state = setup(() => kind === "invented budget" ? budgetAction
      : kind === "unrelated delete" ? { type: "delete_transaction", transaction_id: "3f2a1c4e-1111-4111-8111-111111111111", undo_last: false }
      : kind === "mixed income" ? { type: "several", actions: [expenseAction(), { type: "create_transaction", explicit: true, transactions: [{ transaction_type: "income", amount: "125.00", currency: "GHS", category: "Salary", description: "salary", date: "2026-11-03", payment_method: "", notes: "" }] }] }
      : expenseAction(kind === "wrong amount" ? "300.00" : "30.00"));
    const target = await state.payment(1, { status: "recorded" });
    await olderConfirmation(state);
    const notice = await state.notice(target, false);
    const text = kind === "invented expense" || kind === "invented budget" ? "hello" : kind === "unrelated delete" ? "delete my last expense" : "lunch 30";
    const result = await handleProfileTurn(state.owner, { text, clientId: `closed-unsafe-${kind.replaceAll(" ", "-")}`, replyToPayment: notice.paymentNotice }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(result.messages?.find(row => row.role === "assistant")?.paymentNotice).toEqual(notice.paymentNotice);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect(await state.store.listBudgets(state.owner.profileId)).toEqual([]);
    expect(await state.store.listPendingActions(state.owner.profileId)).toHaveLength(1);
  });
});

describe("natural incoming payment purposes", () => {
  it.each([
    ["birthday money from grandma", "Gift", "birthday gift from grandma"],
    ["birthday cash from grandpa", "Gift", "birthday cash from grandpa"],
    ["money for my birthday from mum", "Gift", "birthday gift from mum"],
    ["grandma sent me Christmas money", "Gift", "Christmas money from grandma"],
    ["graduation money from my aunt", "Gift", "graduation money from my aunt"],
    ["my grandmother gifted me money", "Gift", "Gift from my grandmother"],
    ["I think it was birthday money from grandma", "Gift", "birthday gift from grandma"],
    ["rent from my tenant", "Business", "rental income"],
    ["my tenant paid their rent", "Business", "rental income from my tenant"],
    ["rental income", "Business", "rental income"],
    ["probably rent from my tenant", "Business", "rental income from my tenant"],
  ])("files clear semantic purpose %s for the exact alert without a category bounce", async (text, category, description) => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category, description }] }));
    const other = await state.payment(1, { counterparty: "FICTIONAL SAME PAYER" });
    const target = await state.payment(2, { counterparty: "FICTIONAL SAME PAYER" });
    await olderConfirmation(state);
    await state.notice(target);
    const input = { text, clientId: `natural-${text.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` };
    const first = await handleProfileTurn(state.owner, input, state.deps);
    const replay = await handleProfileTurn(state.owner, input, state.deps);
    expect(first.ledgerChanged).toBe(true);
    expect(first.text).toContain(`under ${category}`);
    expect(first.text).not.toMatch(/was it a gift|what was it|verified|settled|received/i);
    expect(replay.text).toBe(first.text);
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ category, description, amount: "125.00", type: "income" }]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("recorded");
    expect((await state.bank.getMessage(state.owner.profileId, other.id))?.status).toBe("needs_label");
    expect(state.bank.rules.size).toBe(0);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
    expect(state.interpret).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(state.interpret.mock.calls[0][0].history)).not.toContain("FICTIONAL PRIVATE NOTICE BODY");
  });

  it.each([
    ["money from grandma", "Gift", "money from grandma"],
    ["birthday money to grandma", "Gift", "birthday gift"],
    ["birthday money for my sister", "Gift", "birthday gift"],
    ["holding birthday money from grandma", "Gift", "birthday gift"],
    ["school fees from dad", "Gift", "school fees from dad"],
    ["my sister's wedding contribution", "Gift", "wedding contribution"],
    ["rent deposit returned by my landlord", "Business", "rental income"],
    ["birthday cake sales", "Gift", "birthday gift"],
    ["birthday money from cake sales", "Gift", "birthday gift"],
    ["not birthday money from grandma", "Gift", "birthday gift"],
    ["maybe birthday money from grandma", "Gift", "birthday gift"],
    ["birthday money or a loan from grandma", "Gift", "birthday gift"],
    ["rent from my tenant or a loan", "Business", "rental income"],
    ["birthday money from grandma as a loan", "Gift", "birthday gift"],
    ["birthday money from grandma", "Business", "birthday money from grandma"],
    ["birthday money from grandma", "Gift", "Christmas gift from grandma"],
    ["rent from my tenant", "Salary", "salary"],
    ["rent from my tenant", "Business", "rental income from a second apartment"],
  ])("rejects unsupported type/detail for %s (%s / %s)", async (text, category, description) => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category, description }] }));
    const target = await state.payment(1);
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text, clientId: `natural-unsupported-${text.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48)}` }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
    expect(state.bank.rules.size).toBe(0);
  });

  it.each(["he paid me back", "loan repayment from Fictional Payer", "returned the money I lent him", "he paid me back for the tickets"])("records an explicit repayment (%s) against a known matching debt only once", async text => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "repaid" }] }));
    const loans = new MemoryLoanStore();
    state.deps.loans = loans;
    const other = await state.payment(1, { counterparty: "FICTIONAL PAYER" });
    const target = await state.payment(2, { counterparty: "FICTIONAL PAYER" });
    await loans.add(state.owner.profileId, { person: "FICTIONAL PAYER", kind: "lent", amount: "200.00", currency: "GHS", occurredAt: "2026-11-01T12:00:00.000Z", note: "Fictional existing debt", bankMessageId: null });
    await state.notice(target);
    const input = { text, clientId: `natural-repaid-${text.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` };
    const first = await handleProfileTurn(state.owner, input, state.deps);
    await handleProfileTurn(state.owner, input, state.deps);
    expect(first.ledgerChanged).toBe(true);
    expect(first.text).not.toContain("Was it a gift");
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("repaid");
    expect((await state.bank.getMessage(state.owner.profileId, other.id))?.status).toBe("needs_label");
    expect(await loans.list(state.owner.profileId)).toHaveLength(2);
    expect(loanBalances(await loans.list(state.owner.profileId))[0].owed).toBe("75.00");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect(state.bank.rules.size).toBe(0);
    expect(state.interpret).toHaveBeenCalledTimes(1);
  });

  it("does not invent a loan or income for a repayment whose debt is unknown to this owner", async () => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "repaid" }] }));
    const loans = new MemoryLoanStore();
    state.deps.loans = loans;
    await loans.add("77", { person: "FICTIONAL PAYER", kind: "lent", amount: "200.00", currency: "GHS", occurredAt: "2026-11-01T12:00:00.000Z", note: "Fictional other owner's debt", bankMessageId: null });
    const target = await state.payment(1, { counterparty: "FICTIONAL PAYER" });
    await state.notice(target);
    const result = await handleProfileTurn(state.owner, { text: "he paid me back", clientId: "natural-repaid-owner-isolation" }, state.deps);
    expect(result.ledgerChanged).toBe(false);
    expect(await loans.list(state.owner.profileId)).toEqual([]);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
  });
});

describe('outgoing notice duplicate-expense barrier',()=>{
 const action:FinanceAction={type:'create_transaction',explicit:true,transactions:[{transaction_type:'expense',amount:'30.00',currency:'GHS',category:'Food',description:'lunch',date:'2026-11-03',payment_method:'',notes:''}]};
 it('derives direction from the owned source and does not log a captured outgoing expense again',async()=>{
  const state=setup(()=>action),captured=await state.payment(1,{direction:'out',status:'recorded'});
  const existing=await state.store.appendTransaction(expense({amount:'30.00',transactionDate:'2026-11-03'}));
  await state.bank.updateMessage(state.owner.profileId,captured.id,{transactionId:existing.transactionId});
  const notice=await state.notice(captured,false);
  const before=await state.store.listTransactions(state.owner.profileId);
  const reply=await handleProfileTurn(state.owner,{text:'I spent 30 on lunch',clientId:'outgoing-duplicate-expense',replyToPayment:notice.paymentNotice},state.deps);
  expect(reply.actionId).toBeUndefined();expect(reply.text).toContain('Nothing was changed');expect(await state.store.listTransactions(state.owner.profileId)).toEqual(before);
 });
 it('permits a separately requested expense after an explicit new-topic boundary',async()=>{
  const state=setup(()=>action),captured=await state.payment(1,{direction:'out',status:'recorded'});await state.notice(captured,false);
  const reply=await handleProfileTurn(state.owner,{text:'I spent 30 on lunch',clientId:'outgoing-new-topic-expense',newTopic:true,replyToPayment:null},state.deps);
  expect(reply.actionId).toBeTruthy();expect(reply.ledgerChanged).toBe(false);expect(reply.messages?.find(row=>row.role==='assistant')?.paymentNotice).toBeUndefined();
  const yes=await handleProfileTurn(state.owner,{text:'yes',clientId:'outgoing-new-topic-expense-yes',replyToPayment:null},state.deps);
  expect(yes.ledgerChanged).toBe(true);expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{type:'expense',amount:'30.00',description:'Lunch'}]);
 });
});

describe("separate requests after a closed outgoing notice", () => {
  const draft = (type: "income" | "expense", amount = "500.00", category = "Salary", description = "salary", overrides: Record<string, unknown> = {}): FinanceAction => ({ type: "create_transaction", explicit: true, transactions: [{ transaction_type: type, amount, currency: "GHS", category, description, date: "2026-11-03", payment_method: "", notes: "", ...overrides }] });
  async function captured(state: ReturnType<typeof setup>, options: { amount?: string; principal?: string; fee?: string; linkedFee?: string } = {}) {
    const message = await state.payment(1, { direction: "out", status: "recorded", amount: options.amount ?? "30.00", fee: options.fee ?? "0.00" });
    const principal = await state.store.appendTransaction(expense({ amount: options.principal ?? options.amount ?? "30.00", transactionDate: "2026-11-03", sourceUpdateId: `bank:${message.id}` }));
    let feeId: string | undefined;
    if (options.linkedFee) feeId = (await state.store.appendTransaction(expense({ transactionId: "33333333-3333-4333-8333-333333333333", amount: options.linkedFee, category: "Fees", transactionDate: "2026-11-03", sourceUpdateId: `bank:${message.id}:fee` }))).transactionId;
    await state.bank.updateMessage(state.owner.profileId, message.id, { transactionId: principal.transactionId, ...(feeId ? { feeTransactionId: feeId } : {}) });
    return { message, notice: await state.notice(message, false) };
  }

  it("blocks a possible duplicate, then confirms a different expense without reviving an older action", async () => {
    const state = setup(request => request.text === "yes" ? { type: "answer_confirmation", decision: "confirm" } : draft("expense", request.text.includes("50") ? "50.00" : "30.00", request.text.includes("50") ? "Transport" : "Food", request.text.includes("50") ? "transport" : "lunch"));
    const { notice } = await captured(state); await olderConfirmation(state);
    const before = await state.store.listTransactions(state.owner.profileId);
    const refused = await handleProfileTurn(state.owner, { text: "I spent 30 on lunch", clientId: "closed-out-duplicate-one", replyToPayment: notice.paymentNotice }, state.deps);
    expect(refused.text).toContain("Nothing was changed"); expect(refused.text).not.toContain("Ask something else");
    expect(refused.messages?.find(row => row.role === "assistant")?.paymentNotice).toEqual(notice.paymentNotice);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual(before);
    const separate = await handleProfileTurn(state.owner, { text: "I spent 50 on transport", clientId: "closed-out-different-expense", replyToPayment: notice.paymentNotice }, state.deps);
    expect(separate.actionId).toBe("synthetic-payment-reply"); expect(separate.ledgerChanged).toBe(false);
    expect(separate.text).toMatch(ASKS_ABOUT_OLDER);
    expect(separate.messages?.find(row => row.role === "assistant")).toMatchObject({ newTopic: true, paymentNotice: undefined });
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual(before);
    await dropOlder(state, "closed-out-different-drop-older");
    await handleProfileTurn(state.owner, { text: "yes", clientId: "closed-out-different-yes", replyToPayment: null }, state.deps);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(2);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("expired");
    await handleProfileTurn(state.owner, { text: "yes", clientId: "closed-out-late-yes", replyToPayment: null }, state.deps);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(2);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("expired");
  });

  it.each(["25.00", "30.00", "5.00", "27.00", "32.00"])("protects principal, fee and combined captured amounts (%s)", async amount => {
    const state = setup(() => draft("expense", amount, "Food", "lunch"));
    const { notice } = await captured(state, { amount: "30.00", principal: "25.00", linkedFee: "2.00" });
    const before = await state.store.listTransactions(state.owner.profileId);
    const reply = await handleProfileTurn(state.owner, { text: `I spent ${amount} on lunch`, clientId: `closed-out-fee-${amount}`, replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.actionId).toBeUndefined(); expect(reply.text).toContain("Nothing was changed"); expect(await state.store.listTransactions(state.owner.profileId)).toEqual(before);
  });

  it.each([
    ["Record new salary income of GHS 500", "GHS", "2026-11-03"],
    ["I received GHS500 salary", "GHS", "2026-11-03"],
    ["I got 500 salary", "GHS", "2026-11-03"],
    ["salary500", "GHS", "2026-11-03"],
    ["Log salary income of usd 500", "USD", "2026-11-03"],
    ["Record salary income of GHS500 on 2026-11-02", "GHS", "2026-11-02"],
  ])("confirms an independently grounded income request (%s) and only its own action", async (text, currency, date) => {
    const state = setup(() => draft("income", "500.00", "Salary", "salary", { currency, date }));
    const { notice } = await captured(state); await olderConfirmation(state);
    const reply = await handleProfileTurn(state.owner, { text, clientId: `closed-out-income-${currency}-${date}`, replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.actionId).toBe("synthetic-payment-reply"); expect(reply.ledgerChanged).toBe(false);
    expect(reply.text).toMatch(ASKS_ABOUT_OLDER);
    expect(reply.messages?.find(row => row.role === "assistant")).toMatchObject({ newTopic: true, paymentNotice: undefined });
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
    await dropOlder(state, `closed-out-income-no-${currency}-${date}`);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
    const yes = { text: "yes", clientId: `closed-out-income-yes-${currency}-${date}`, replyToPayment: null };
    await handleProfileTurn(state.owner, yes, state.deps); await handleProfileTurn(state.owner, yes, state.deps);
    expect((await state.store.listTransactions(state.owner.profileId)).filter(row => row.type === "income")).toMatchObject([currency === "USD"
      ? { amount: "6000.00", currency: "GHS", notes: "Paid USD 500.00", transactionDate: date, category: "Salary" }
      : { amount: "500.00", currency, transactionDate: date, category: "Salary" }]);
    expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("expired");
  });

  it.each([
    ["Record salary income of -500", {}], ["Record salary income of -GHS500", {}], ["Record salary income of −500", {}],
    ["Record salary income of GHS500 and tax 100", {}], ["Record salary income of GHS500 USD", {}],
    ["Record salary income of GHS500 on 2026-11-02", { date: "2026-11-03" }],
    ["Record salary income of GHS500 on 2026-11-02", { date: undefined }],
    ["Record salary income of GHS500 on 2026-11-31", { date: "2026-11-31" }],
    ["Record salary income of GHS500", { amount: "600.00" }], ["Record salary income of GHS500", { currency: "USD" }],
    ["Record income of GHS500 from dad", { category: "Gift", description: "gift" }],
    ["Record business500 for supplies", { category: "Business", description: "supplies" }],
    ["Record salary income of GHS500", { description: "未提供" }], ["Record salary income of GHS500", { notes: "invented detail" }],
    ["That was salary of GHS500", {}], ["Record income of GHS500 as a refund", { category: "Refund", description: "refund" }],
    ["Record salary income of GHS500 from a loan", {}], ["Maybe record salary income of GHS500", {}],
    ["I received500 gift on behalf of Aunt", { category: "Gift", description: "gift" }],
    ["Record salary income500 I owe Aunt", {}],
    ["gift500 for my friend", { category: "Gift", description: "gift" }],
    ["Record gift500 to my friend", { category: "Gift", description: "gift" }],
    ["I made500 gift for John", { category: "Gift", description: "gift" }],
    ["Record salary income of GHS 5 USD", { amount: "5.00" }],
  ] as [string, Record<string, unknown>][])("rejects ambiguous or model-invented independent income (%s)", async (text, overrides) => {
    const state = setup(() => draft("income", "500.00", "Salary", "salary", overrides));
    const { notice } = await captured(state); const before = await state.store.listTransactions(state.owner.profileId);
    const result = await handleProfileTurn(state.owner, { text, clientId: "closed-out-income-rejected", replyToPayment: notice.paymentNotice }, state.deps);
    expect(result.actionId).toBeUndefined(); expect(await state.store.listTransactions(state.owner.profileId)).toEqual(before);
  });

  it.each(["open-outgoing", "stale-closed-outgoing", "closed-incoming", "foreign-outgoing", "missing"])("keeps income held for %s source context", async kind => {
    const state = setup(() => draft("income"));
    const source = await state.payment(1, { direction: kind === "closed-incoming" ? "in" : "out", status: ["open-outgoing", "stale-closed-outgoing"].includes(kind) ? "needs_label" : "recorded", ...(kind === "foreign-outgoing" ? { ownerId: "foreign" } : {}) });
    const notice = await state.notice(source, kind === "open-outgoing");
    if (kind === "missing") state.deps.bank = null;
    const result = await handleProfileTurn(state.owner, { text: "Record salary income of GHS500", clientId: `closed-income-source-${kind}`, replyToPayment: notice.paymentNotice }, state.deps);
    expect(result.actionId).toBeUndefined(); expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("does not use a full history scan or invent details to distinguish an outgoing expense", async () => {
    const state = setup(() => draft("expense", "50.00", "Transport", "未提供"));
    const { notice, message } = await captured(state);
    const lookup = vi.spyOn(state.store, "findTransactionsBySource");
    const reply = await handleProfileTurn(state.owner, { text: "I spent 50 on transport", clientId: "closed-out-invented-expense", replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.actionId).toBeUndefined(); expect(lookup).not.toHaveBeenCalled();
    expect((await state.bank.getMessage(state.owner.profileId, message.id))?.status).toBe("recorded");
  });

  it.each(["in", "out"] as const)("does not let a false closed flag bypass a server-open %s payment or revive old yes", async direction => {
    const state = setup(request => request.text === "yes" ? { type: "answer_confirmation", decision: "confirm" } : draft("expense", "50.00", "Transport", "transport"));
    const source = await state.payment(1, { direction, status: "needs_label", amount: "30.00" });
    const notice = await state.notice(source, false); await olderConfirmation(state);
    const result = await handleProfileTurn(state.owner, { text: "I spent 50 on transport", clientId: `server-open-false-closed-${direction}`, replyToPayment: notice.paymentNotice }, state.deps);
    expect(result.actionId).toBeUndefined(); expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
    await handleProfileTurn(state.owner, { text: "yes", clientId: `server-open-old-yes-${direction}`, replyToPayment: null }, state.deps);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]); expect((await state.store.getPendingAction("older-confirmation"))?.status).toBe("pending");
  });

  it.each([
    ["I spent USD50 on transport", "expense", "50.00", "Transport", "transport", { currency: "USD" }],
    ["I spent 30 on lunch on 2026-11-02", "expense", "30.00", "Food", "lunch", { date: "2026-11-02" }],
  ] as [string, "income" | "expense", string, string, string, Record<string, unknown>][])("confirms clearly distinct explicit currency/date evidence (%s)", async (text, type, amount, category, description, overrides) => {
    const state = setup(() => draft(type, amount, category, description, overrides));
    const { notice, message } = await captured(state);
    const lookup = vi.spyOn(state.store, "findTransactionsBySource");
    const reply = await handleProfileTurn(state.owner, { text, clientId: "closed-out-separate-evidence", replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.actionId).toBe("synthetic-payment-reply"); expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
    expect(lookup).toHaveBeenCalledExactlyOnceWith(state.owner.profileId, `bank:${message.id}`);
  });

  it.each([["I spent 50 on transport", "50.00", true], ["I spent 30 on lunch", "30.00", false], ["I spent 42 on lunch", "42.00", false]] as const)("checks a new expense against the entry a captured payment was matched to (%s)", async (text, amount, offered) => {
    const state = setup(() => draft("expense", amount, offered ? "Transport" : "Food", offered ? "transport" : "lunch"));
    const source = await state.payment(1, { direction: "out", status: "matched", amount: "30.00" });
    const manual = await state.store.appendTransaction(expense({ amount: "42.00", transactionDate: "2026-11-03" }));
    await state.bank.updateMessage(state.owner.profileId, source.id, { transactionId: manual.transactionId });
    const notice = await state.notice(source, false);
    const reply = await handleProfileTurn(state.owner, { text, clientId: "closed-out-external-match", replyToPayment: notice.paymentNotice }, state.deps);
    expect(Boolean(reply.actionId)).toBe(offered);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
  });

  it.each(["I spent -50 on transport", "I spent -GHS50 on transport", "I spent −50 on transport", "I spent 50 on transport on 2026-11-31"])("does not turn signed prose or an impossible date into a separate expense (%s)", async text => {
    const state = setup(() => draft("expense", "50.00", "Transport", "transport"));
    const { notice } = await captured(state), lookup = vi.spyOn(state.store, "findTransactionsBySource");
    const result = await handleProfileTurn(state.owner, { text, clientId: "closed-out-unsafe-expense-prose", replyToPayment: notice.paymentNotice }, state.deps);
    expect(result.actionId).toBeUndefined(); expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1); expect(lookup).not.toHaveBeenCalled();
  });

  it.each([
    ["I spent 50 on transport yesterday", "2026-11-02"], ["I spent 50 on transport on 2026-11-02", "2026-11-02"], ["Yesterday I spent 50 on transport", "2026-11-02"],
    ["I spent 50 on transport last night", "2026-11-02"], ["I spent 50 on transport 2 days ago", "2026-11-01"], ["On Sunday I spent 50 on transport", "2026-11-01"],
    ["I spent 50 on transport on 28 October", "2026-10-28"],
  ])("puts a new expense on the day the person said, even when the model misses it (%s)", async (text, date) => {
    const state = setup(() => draft("expense", "50.00", "Transport", "transport"));
    const { notice } = await captured(state);
    const reply = await handleProfileTurn(state.owner, { text, clientId: "closed-out-said-day", replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.actionId).toBe("synthetic-payment-reply");
    expect((await state.store.getPendingAction(reply.actionId!))?.payloadJson).toContain(`"date":"${date}"`);
    expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
  });

  it.each(["two-expenses", "two-incomes", "extra-note"])("rejects multiple model actions for one independent request (%s)", async kind => {
    const entry = kind === "two-expenses" ? draft("expense", "50.00", "Transport", "transport") : draft("income");
    const state = setup(() => ({ type: "several", actions: [entry, kind === "extra-note" ? { type: "remember_about_me", note: "An unrelated model-invented note" } : entry] }));
    const addNote = vi.fn();
    state.deps.notebook = { list: async () => [], add: addNote, remove: vi.fn() };
    const { notice } = await captured(state);
    const reply = await handleProfileTurn(state.owner, { text: kind === "two-expenses" ? "I spent 50 on transport" : "Record salary income of GHS500", clientId: `closed-out-several-${kind}`, replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.actionId).toBeUndefined(); expect(reply.text).toContain("Nothing was changed");
    expect(await state.store.listPendingActions(state.owner.profileId)).toEqual([]); expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
    expect(addNote).not.toHaveBeenCalled();
  });

  it("checks both currency sides of a one-digit outgoing expense", async () => {
    for (const conflict of [false, true]) {
      const state = setup(() => draft("expense", "5.00", "Food", "lunch"));
      const { notice } = await captured(state);
      const reply = await handleProfileTurn(state.owner, { text: conflict ? "I spent GHS5 USD on lunch" : "I spent GHS5 on lunch", clientId: "closed-out-one-digit-currency", replyToPayment: notice.paymentNotice }, state.deps);
      expect(reply.actionId).toBe(conflict ? undefined : "synthetic-payment-reply");
      expect(await state.store.listPendingActions(state.owner.profileId)).toHaveLength(conflict ? 0 : 1);
      expect(await state.store.listTransactions(state.owner.profileId)).toHaveLength(1);
    }
  });
});

describe("captured payment notices cannot be skipped", () => {
  it.each(["in", "out"] as const)("has no Skip answer and keeps a typed dismissal pending for %s alerts", async direction => {
    for (const text of ["skip", "skip it", "please ignore this payment", "dismiss it", "leave it out"]) {
      const state = setup(() => ({ type: "label_payments", answers: [{ items: [1], action: "skip" }] }));
      const source = await state.payment(1, { direction });
      const notice = await state.notice(source);
      const choices = await openChoices(state.owner, state.deps, notice);
      expect(choices.flat().map(choice => choice.label)).not.toContain("Skip");
      const before = await state.bank.getMessage(state.owner.profileId, source.id);
      const input = { text, clientId: `no-skip-${direction}-${text.replaceAll(" ", "-")}`, replyToPayment: notice.paymentNotice };
      const first = await handleProfileTurn(state.owner, input, state.deps);
      expect(first.text).toContain("still needs a category");
      expect(first.text).not.toContain("Ask something else");
      expect(first.choices?.flat().map(choice => choice.label)).toContain(direction === "in" ? "Gift" : "Food");
      expect(first.choices?.flat().map(choice => choice.label)).not.toContain("Skip");
      expect(first.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: source.id, requiresPurpose: true });
      expect((await handleProfileTurn(state.owner, input, state.deps)).text).toBe(first.text);
      expect(await state.bank.getMessage(state.owner.profileId, source.id)).toEqual(before);
      expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
      expect(state.interpret).not.toHaveBeenCalled();
    }
  });

  it.each(["mac", "shortcut", "manual", "screenshot"] as const)("blocks a stale ordinary s callback from %s without changing its source", async channel => {
    const state = setup();
    const source = await state.payment(1, { channel });
    const notice = await state.notice(source);
    const before = await state.bank.getMessage(state.owner.profileId, source.id);
    const input = { choice: `b:${source.id}:s`, clientId: `stale-skip-${channel}`, replyToPayment: notice.paymentNotice };
    const reply = await handleProfileTurn(state.owner, input, state.deps);
    expect(reply.text).toContain("still needs a category");
    expect(reply.messages?.find(message => message.role === "assistant")?.paymentNotice).toEqual({ bankMessageId: source.id, requiresPurpose: true });
    expect((await handleProfileTurn(state.owner, input, state.deps)).text).toBe(reply.text);
    expect(await state.bank.getMessage(state.owner.profileId, source.id)).toEqual(before);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("does not let a model-produced skip discard the exact unresolved source", async () => {
    const state = setup(request => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "skip" }] }));
    const source = await state.payment(1);
    const notice = await state.notice(source);
    const before = await state.bank.getMessage(state.owner.profileId, source.id);
    const reply = await handleProfileTurn(state.owner, { text: "it was a small test transfer, leave it out", clientId: "model-must-not-skip", replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.text).toContain("still needs a category");
    expect(state.interpret).toHaveBeenCalledOnce();
    expect(await state.bank.getMessage(state.owner.profileId, source.id)).toEqual(before);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("does not use a stale callback to switch the exact notice or reach another owner", async () => {
    const state = setup();
    const target = await state.payment(1), older = await state.payment(2), foreign = await state.payment(3, { ownerId: "another-owner" });
    const notice = await state.notice(target);
    for (const source of [older, foreign]) {
      const reply = await handleProfileTurn(state.owner, { choice: `b:${source.id}:s`, clientId: `no-skip-other-${source.id}`, replyToPayment: notice.paymentNotice }, state.deps);
      expect(reply.text).toContain("no longer valid");
    }
    expect(await chooseLabel(state.ingest, state.owner, `b:${foreign.id}:s`)).toBeNull();
    expect((await state.bank.getMessage(state.owner.profileId, target.id))?.status).toBe("needs_label");
    expect((await state.bank.getMessage(state.owner.profileId, older.id))?.status).toBe("needs_label");
    expect((await state.bank.getMessage("another-owner", foreign.id))?.status).toBe("needs_label");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("answers a question about something else while a payment question is open, and keeps the payment waiting", async () => {
    const state = setup(() => ({ type: "chat", message: "Fictional answer about this week." }));
    const source = await state.payment(1);
    const notice = await state.notice(source);
    const reply = await handleProfileTurn(state.owner, { text: "how much have I spent this week?", clientId: "open-question-other-topic", replyToPayment: notice.paymentNotice }, state.deps);
    expect(state.interpret).toHaveBeenCalled();
    expect(reply.text).toContain("Fictional answer about this week.");
    expect((await state.bank.getMessage(state.owner.profileId, source.id))?.status).toBe("needs_label");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("offers a card for a different spend typed while a payment question is open", async () => {
    const state = setup(() => ({ type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "20.00", currency: "GHS", category: "Food", description: "lunch", payment_method: "", notes: "" }] }));
    const source = await state.payment(1);
    const notice = await state.notice(source);
    const reply = await handleProfileTurn(state.owner, { text: "I spent 20 on lunch", clientId: "open-question-new-spend", replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.actionId).toBeDefined();
    expect((await state.store.listPendingActions(state.owner.profileId)).find(action => action.actionId === reply.actionId)?.payloadJson).toContain('"amount":"20.00"');
    expect((await state.bank.getMessage(state.owner.profileId, source.id))?.status).toBe("needs_label");
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("a new-topic message leaves the source pending and available to reopen", async () => {
    const state = setup(() => ({ type: "chat", message: "We can talk about something else." }));
    const source = await state.payment(1);
    const notice = await state.notice(source);
    const before = await state.bank.getMessage(state.owner.profileId, source.id);
    const reply = await handleProfileTurn(state.owner, { text: "let's talk about saving", clientId: "no-skip-ask-something-else", replyToPayment: notice.paymentNotice, newTopic: true }, state.deps);
    expect(reply.messages?.find(message => message.role === "assistant")?.paymentNotice).toBeUndefined();
    expect(reply.messages?.find(message => message.role === "assistant")?.newTopic).toBe(true);
    expect((await currentQuestion(state.ingest, state.owner, { currentMessageId: source.id }))?.message.id).toBe(source.id);
    expect((await openChoices(state.owner, state.deps, notice)).flat().map(choice => choice.label)).toContain("Gift");
    expect(await state.bank.getMessage(state.owner.profileId, source.id)).toEqual(before);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("rejects a model skip before undoing any recent valid classification", async () => {
    const state = setup();
    const source = await state.payment(1);
    const labelled = await applyLabel(state.ingest, state.owner, source.id, { kind: "category", category: "Business", description: "Fictional freelance work" });
    expect(labelled.ok).toBe(true);
    if (!labelled.ok) throw new Error("Synthetic classification was not saved");
    await state.bank.saveUndo(state.owner.profileId, labelled.changes);
    const before = await state.bank.getMessage(state.owner.profileId, source.id);
    const finances = await state.store.listTransactions(state.owner.profileId);
    const waiting = await waitingPayments(state.ingest, state.owner);
    expect(waiting?.recent).toHaveLength(1);
    const reply = await applyResolved(state.ingest, state.owner, "skip that", [{ messageIds: [source.id], label: { kind: "skip" } }], waiting!);
    expect(reply?.text).toContain("haven't removed or changed");
    expect(await state.bank.getMessage(state.owner.profileId, source.id)).toEqual(before);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual(finances);
  });

  it("leaves historical skipped records unchanged when a stale skip reaches the write guard", async () => {
    const state = setup();
    const source = await state.payment(1, { status: "skipped" });
    const before = await state.bank.getMessage(state.owner.profileId, source.id);
    expect((await applyLabel(state.ingest, state.owner, source.id, { kind: "skip" })).ok).toBe(false);
    expect(await state.bank.getMessage(state.owner.profileId, source.id)).toEqual(before);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("does not turn an unmatched hold-settlement callback into an ordinary skip", async () => {
    const state = setup();
    const source = await state.payment(1, { direction: "out", kind: "hold_settle" });
    const notice = await state.notice(source);
    const before = await state.bank.getMessage(state.owner.profileId, source.id);
    const reply = await handleProfileTurn(state.owner, { choice: `b:${source.id}:s`, clientId: "no-skip-unmatched-hold", replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.text).toContain("still needs a category");
    expect(await state.bank.getMessage(state.owner.profileId, source.id)).toEqual(before);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });
});

describe("talking to Alfred right after a payment is logged from a text", () => {
  type Item = { amount: string; category: string; description: string; date?: string; currency?: string; notes?: string; payment_method?: string };
  const log = (...items: Item[]): FinanceAction => ({ type: "create_transaction", explicit: true, transactions: items.map((item) => ({ transaction_type: "expense", currency: "GHS", payment_method: "", notes: "", ...item })) });
  const bills = [{ amount: "500.00", category: "Utilities", description: "Electricity bill", date: "2026-11-02" }, { amount: "500.10", category: "Subscriptions", description: "Starlink subscription", date: "2026-11-02" }];
  const BILLS = "Spent 1,000.1 yesterday. 500 on electricity bills and 500.1 on starlink subscription";

  async function logged(state: ReturnType<typeof setup>, category = "Money out", overrides: Partial<NewBankMessage> = {}) {
    const direction = overrides.direction ?? "out";
    const message = await state.payment(1, { channel: "shortcut", direction, status: "recorded", amount: "12.00", counterparty: "FICTIONAL KOJO", ...overrides });
    const entry = await state.store.appendTransaction(expense({ type: direction === "in" ? "income" : "expense", amount: "12.00", category, description: "Fictional Kojo", transactionDate: message.occurredAt.slice(0, 10), sourceUpdateId: `bank:${message.id}` }));
    await state.bank.updateMessage(state.owner.profileId, message.id, { transactionId: entry.transactionId });
    await state.notice(message, false);
    return message;
  }
  const say = (state: ReturnType<typeof setup>, text: string, clientId = "after-a-card-one") => handleProfileTurn(state.owner, { text, clientId }, state.deps);
  const rows = (state: ReturnType<typeof setup>) => state.store.listTransactions(state.owner.profileId);

  it.each([
    ["one action", log(...bills)],
    ["two actions", { type: "several", actions: [log(bills[0]), log(bills[1])] } as InterpretedAction],
    ["no dates", log(...bills.map(({ amount, category, description }) => ({ amount, category, description })))],
    ["today by mistake", log(...bills.map((item) => ({ ...item, date: "2026-11-03" })))],
  ])("offers two payments from yesterday on one card, then saves both (%s)", async (_, action) => {
    const state = setup(() => action);
    await logged(state);
    const card = await say(state, BILLS);
    expect(card.text).toContain("Save these 2 transactions?");
    expect(card.actionId).toBeTruthy();
    expect(await rows(state)).toHaveLength(1);
    const saved = await say(state, "yes", "after-a-card-two");
    expect(saved.ledgerChanged).toBe(true);
    expect((await rows(state)).filter((row) => row.transactionDate === "2026-11-02").map((row) => row.amount).sort()).toEqual(["500.00", "500.10"]);
  });

  it("does the same while the card's own question is still open, and keeps that payment waiting", async () => {
    const state = setup(() => log(...bills));
    const source = await state.payment(1, { channel: "shortcut", direction: "out", amount: "12.00" });
    await state.notice(source, true);
    expect((await say(state, BILLS)).text).toContain("Save these 2 transactions?");
    expect((await say(state, "yes", "after-a-card-two")).ledgerChanged).toBe(true);
    expect(await rows(state)).toHaveLength(2);
    expect((await state.bank.getMessage(state.owner.profileId, source.id))?.status).toBe("needs_label");
  });

  it("refuses an amount nobody said, or one said once and logged twice", async () => {
    for (const action of [log(bills[0], { ...bills[1], amount: "700.00" }), log(bills[0], bills[0])]) {
      const state = setup(() => action);
      await logged(state);
      const reply = await say(state, BILLS);
      expect(reply.actionId).toBeUndefined();
      expect(await rows(state)).toHaveLength(1);
    }
  });

  it("names the payment it might repeat, and takes the message on its own the second time", async () => {
    const state = setup(() => log({ amount: "12.00", category: "Food", description: "lunch", date: "2026-11-03" }));
    await logged(state);
    const first = await say(state, "I spent 12 on lunch");
    expect(first.actionId).toBeUndefined();
    expect(first.text).toContain("GH₵12.00 payment I just logged");
    const second = await say(state, "I spent 12 on lunch", "after-a-card-two");
    expect(second.actionId).toBeTruthy();
    expect(await rows(state)).toHaveLength(1);
  });

  it("takes \"another\" at its word", async () => {
    const state = setup(() => log({ amount: "12.00", category: "Food", description: "lunch", date: "2026-11-03" }));
    await logged(state);
    expect((await say(state, "I spent another 12 on lunch")).actionId).toBeTruthy();
  });

  it.each([["Food", "Food"], ["It was for lunch", "Food"], ["lunch with friends", "Food"], ["airtime", "Utilities"], ["netflix", "Subscriptions"]])("files the payment when its question is answered in words (%s)", async (text, category) => {
    const state = setup();
    await logged(state);
    const reply = await say(state, text);
    expect(reply.text).toBe(`Filed GH₵12.00 under ${category}.`);
    expect(reply.ledgerChanged).toBe(true);
    expect(await rows(state)).toMatchObject([{ category, amount: "12.00" }]);
    expect(state.interpret).not.toHaveBeenCalled();
  });

  it("files money in, and redraws the card", async () => {
    const state = setup();
    const redraw = vi.fn(async () => 1);
    state.deps.redrawNotices = redraw;
    const message = await logged(state, "Money in", { direction: "in" });
    expect((await say(state, "salary")).text).toContain("under Salary");
    expect(await rows(state)).toMatchObject([{ category: "Salary", type: "income" }]);
    expect(redraw).toHaveBeenCalledExactlyOnceWith(state.owner.profileId, [message.id]);
  });

  it("changes a filed payment only when told to", async () => {
    const state = setup(() => ({ type: "chat", message: "Fictional chat." }));
    await logged(state, "Transport");
    await say(state, "lunch");
    expect(await rows(state)).toMatchObject([{ category: "Transport" }]);
    await handleProfileTurn(state.owner, { text: "no, it was food", clientId: "after-a-card-two", replyToPayment: { bankMessageId: (await state.bank.listMessages(state.owner.profileId))[0].id, requiresPurpose: false } }, state.deps);
    expect(await rows(state)).toMatchObject([{ category: "Food" }]);
  });

  it.each(["how much on food?", "set my food budget to 200", "food or transport", "not food", "I split food with Ama"])("doesn't take something else for an answer (%s)", async (text) => {
    const state = setup(() => ({ type: "chat", message: "Fictional chat." }));
    await logged(state);
    await say(state, text);
    expect(await rows(state)).toMatchObject([{ category: "Money out" }]);
  });

  const chat = (): InterpretedAction => ({ type: "chat", message: "Fictional chat." });
  const lunch = (amount: string, date?: string): Item => ({ amount, category: "Food", description: "lunch", ...(date ? { date } : {}) });
  const taxi = (amount: string, date?: string): Item => ({ amount, category: "Transport", description: "taxi", ...(date ? { date } : {}) });
  const TODAY = "2026-11-03", YESTERDAY = "2026-11-02";
  async function offered(state: ReturnType<typeof setup>, reply: { actionId?: string }) {
    if (!reply.actionId) return null;
    return JSON.parse((await state.store.getPendingAction(reply.actionId))!.payloadJson).transactions as { amount: string; category: string; description: string; date: string; notes: string; paymentMethod: string }[];
  }
  const asWeb = async (state: ReturnType<typeof setup>) => paymentReplyContext((await state.messages.listRecent(state.owner.profileId, 10)).map(toThreadMessage)) ?? null;

  it.each([
    "I didn't buy food", "don't file it as food", "what did I spend on food this week", "why is transport so high", "cancel my netflix subscription", "my rent is due tomorrow",
    "I need to buy fuel", "thanks, off to lunch", "and on transport", "add a category called groceries", "no worries, I'm home", "lunch is ready", "is it food", "save it", "it was $12 for lunch", "it was 50 for lunch",
  ])("leaves the payment alone and asks the model when the message is not an answer (%s)", async (text) => {
    for (const category of ["Money out", "Transport"]) {
      const state = setup(chat);
      await logged(state, category);
      expect((await say(state, text)).text).toBe("Fictional chat.");
      expect(await rows(state)).toMatchObject([{ category, amount: "12.00" }]);
      expect(state.interpret).toHaveBeenCalledOnce();
    }
  });

  it.each(["my salary is late this month", "thanks for the gift idea", "I need a gift for my mum"])("leaves money in alone too (%s)", async (text) => {
    const state = setup(chat);
    await logged(state, "Money in", { direction: "in" });
    await say(state, text);
    expect(await rows(state)).toMatchObject([{ category: "Money in" }]);
  });

  it.each(["I already logged this lunch", "I didn't pay for food", "It's a late text, the fuel was last week"])("offers to remove a payment the person disputes, whatever it was for (%s)", async (text) => {
    const state = setup();
    await logged(state);
    expect((await say(state, text)).text).toMatch(/^Remove Fictional Kojo/);
    expect(await rows(state)).toMatchObject([{ category: "Money out" }]);
  });

  it.each(["It was 12 for lunch", "it was GHS 12.00 for lunch", "The 12 was for lunch", "that was 12.50 for lunch"])("files the payment when the answer states its own amount (%s)", async (text) => {
    const state = setup();
    await logged(state, "Money out", { fee: "0.50" });
    expect((await say(state, text)).text).toBe("Filed GH₵12.00 under Food.");
    await say(state, text, "after-a-card-two");
    expect(await rows(state)).toMatchObject([{ category: "Food", amount: "12.00" }]);
    expect(state.interpret).not.toHaveBeenCalled();
  });

  it.each(["web", "iPhone"])("logs a refused message when it is sent again from the %s", async (client) => {
    const state = setup(() => log(lunch("12.00", TODAY)));
    await logged(state);
    const send = async (clientId: string) => handleProfileTurn(state.owner, { text: "I spent 12 on lunch", clientId, ...(client === "web" ? { replyToPayment: await asWeb(state) } : {}) }, state.deps);
    expect((await send("sent-again-one")).text).toContain("send it again and I'll log it");
    const card = await send("sent-again-two");
    expect(await offered(state, card)).toMatchObject([{ amount: "12.00", category: "Food" }]);
    expect(await rows(state)).toMatchObject([{ category: "Money out" }]);
  });

  it("still files the card's payment, and no older one, when an answer follows a refusal", async () => {
    const state = setup((request) => request.text === "I spent 12 on lunch" ? log(lunch("12.00", TODAY))
      : { type: "label_payments", answers: [{ items: [1], action: "category", category: "Transport", description: "transport" }] });
    const older = await state.payment(5, { direction: "out", amount: "40.00" });
    await logged(state);
    const send = async (text: string, clientId: string) => handleProfileTurn(state.owner, { text, clientId, replyToPayment: await asWeb(state) }, state.deps);
    await send("I spent 12 on lunch", "refused-then-one");
    await send("it was transport to a far place", "refused-then-two");
    expect(await rows(state)).toMatchObject([{ category: "Money out" }]);
    expect((await send("It was for lunch", "refused-then-three")).text).toBe("Filed GH₵12.00 under Food.");
    expect((await state.bank.getMessage(state.owner.profileId, older.id))?.status).toBe("needs_label");
  });

  it("takes an answer typed after a button tap for the tapped payment, not an older one", async () => {
    const state = setup((request) => ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category: "Transport", description: "transport" }] }));
    const older = await state.payment(1, { direction: "out", amount: "40.00" });
    const target = await state.payment(2, { direction: "out", amount: "125.00", counterparty: "" });
    await state.bank.updateMessage(state.owner.profileId, older.id, { askedAt: NOW.toISOString() });
    await state.notice(target);
    await handleProfileTurn(state.owner, { choice: `b:${target.id}:s`, clientId: "tapped-then-typed-one" }, state.deps);
    await say(state, "It was for transport", "tapped-then-typed-two");
    const status = async (id: string) => (await state.bank.getMessage(state.owner.profileId, id))?.status;
    expect([await status(older.id), await status(target.id)]).toEqual(["needs_label", "recorded"]);
  });

  it.each([
    ["10 on lunch and 2 on water", [lunch("10.00"), { ...lunch("2.00"), description: "water" }]],
    ["Spent 12 today. 10 on lunch and 2 on taxi", [lunch("10.00"), taxi("2.00")]],
    ["I spent 12 today, 5 of it on taxi", [taxi("5.00")]],
    ["12.50 for lunch", [lunch("12.50")]],
    ["lunch, 12.5 with the fee", [lunch("12.50")]],
    ["I spent 12 on lunch and also 30 on taxi", [lunch("12.00"), taxi("30.00")]],
    ["I spent 12 on lunch", [lunch("12.00", "2026-10-20")]],
    ["I spent 12 on lunch for the trip on Sunday", [lunch("12.00", "2026-11-01")]],
  ])("doesn't offer the card's own payment as a new one (%s)", async (text, items) => {
    for (const open of [false, true]) {
      const state = setup(() => log(...items));
      if (open) await state.notice(await state.payment(1, { channel: "shortcut", direction: "out", amount: "12.00", fee: "0.50" }), true);
      else await logged(state, "Money out", { fee: "0.50" });
      const reply = await say(state, text);
      expect(reply.actionId).toBeUndefined();
      expect(reply.text).toContain(open ? "What was that for?" : "Nothing was changed");
      expect(await rows(state)).toHaveLength(open ? 0 : 1);
    }
  });

  it.each([undefined, TODAY])("asks before repeating yesterday's payment when no day is named (model date %s)", async (date) => {
    const state = setup(() => log(lunch("12.00", date)));
    await logged(state, "Money out", { occurredAt: "2026-11-02T20:00:00.000Z" });
    expect((await say(state, "I spent 12 on lunch")).actionId).toBeUndefined();
  });

  it.each(["Spent 12 on lunch yesterday", "Also, I spent 12 on lunch", "I spent 12 on lunch again"])("offers a payment of the same amount that the person sets apart (%s)", async (text) => {
    const state = setup(() => log(lunch("12.00")));
    await logged(state);
    expect(await offered(state, await say(state, text))).toHaveLength(1);
  });

  it.each([
    ["Paid 50 on taxi for the trip on Saturday", [taxi("50.00", TODAY)], [TODAY]],
    ["Paid 50 for a taxi to mum's birthday on 12 December", [taxi("50.00", "2026-12-12")], [TODAY]],
    ["Yesterday was rough. Spent 50 on lunch", [lunch("50.00")], [TODAY]],
    ["Spent 50 on lunch yesterday and 20 on taxi today", [lunch("50.00"), taxi("20.00")], [YESTERDAY, TODAY]],
    ["Spent 50 on lunch yesterday and 20 on taxi on Sunday", [lunch("50.00"), taxi("20.00")], [YESTERDAY, "2026-11-01"]],
    ["Spent 50 on lunch yesterday. Also 20 on taxi just now", [lunch("50.00", YESTERDAY), taxi("20.00")], [YESTERDAY, TODAY]],
    ["Spent 70 yesterday. 50 on lunch and 20 on taxi", [lunch("50.00", YESTERDAY), taxi("20.00", TODAY)], [YESTERDAY, YESTERDAY]],
    ["Yesterday:\n- 50 on lunch\n- 20 on taxi", [lunch("50.00"), taxi("20.00")], [YESTERDAY, YESTERDAY]],
    ["I spent 50 on lunch", [lunch("50.00", "2026-09-14")], [TODAY]],
    ["I spent 50 on lunch last week", [lunch("50.00", "2026-10-27")], ["2026-10-27"]],
    ["I spent 50 on lunch on the 28th", [lunch("50.00", "2026-10-28")], ["2026-10-28"]],
  ])("dates each payment on the day said for it (%s)", async (text, items, dates) => {
    const state = setup(() => log(...items));
    await logged(state);
    expect((await offered(state, await say(state, text)))?.map((item) => item.date)).toEqual(dates);
  });

  it("leaves the stated total off the card, but not a payment that happens to equal the others", async () => {
    for (const [text, items, amounts] of [
      [BILLS, [{ amount: "1000.10", category: "Utilities", description: "Bills" }, ...bills], ["500.00", "500.10"]],
      ["30 on groceries: 10 on lunch, 20 on taxi", [{ ...lunch("30.00"), description: "groceries" }, lunch("10.00"), taxi("20.00")], ["10.00", "20.00"]],
      ["10 on lunch, 20 on bread and 30 on taxi", [lunch("10.00"), { ...lunch("20.00"), description: "bread" }, taxi("30.00")], ["10.00", "20.00", "30.00"]],
    ] as [string, Item[], string[]][]) {
      const state = setup(() => log(...items));
      await logged(state);
      expect((await offered(state, await say(state, text)))?.map((item) => item.amount)).toEqual(amounts);
    }
  });

  it("puts only what the person said on the card", async () => {
    const state = setup(() => log({ amount: "50.00", category: "Rent", description: "Electricity for a fictional shop", notes: "paid by a fictional friend", payment_method: "Visa" }));
    await logged(state);
    expect(await offered(state, await say(state, "I spent 50 on electricity yesterday"))).toEqual([
      expect.objectContaining({ amount: "50.00", category: "Utilities", description: "electricity", date: YESTERDAY, notes: "", paymentMethod: "" }),
    ]);
  });

  it.each(["I spent $20 on taxi", "I spent 20 dollars on taxi", "I spent 20 USD on taxi"])("reads the currency the person said (%s)", async (text) => {
    const state = setup(() => log(taxi("20.00")));
    await logged(state);
    expect(await offered(state, await say(state, text))).toMatchObject([{ amount: "240.00", currency: "GHS", notes: "Paid USD 20.00" }]);
  });

  it.each([
    "Spent 70 yesterday - 50 on lunch and 20 on taxi", "Yesterday: lunch - 50, taxi - 20", "Yesterday: lunch -50, taxi -20", "Yesterday I paid 50 for lunch + 20 for taxi", "+50 lunch, +20 taxi yesterday",
    "lunch 50 taxi 20 yesterday", "Spent 50 on lunch and 20 on taxi yesterday. Can you log both?", "Can you log 50 on lunch and 20 on taxi yesterday?",
  ])("offers plainly written payments (%s)", async (text) => {
    const state = setup(() => log(lunch("50.00"), taxi("20.00")));
    await logged(state);
    expect((await offered(state, await say(state, text)))?.map((item) => `${item.amount} ${item.date}`)).toEqual([`50.00 ${YESTERDAY}`, `20.00 ${YESTERDAY}`]);
  });

  it("doesn't read the start of an item as a month", async () => {
    const state = setup(() => log({ amount: "40.00", category: "Food", description: "market" }, { amount: "85.00", category: "Subscriptions", description: "decoder" }));
    await logged(state);
    expect((await offered(state, await say(state, "Yesterday: market 40, decoder 85")))?.map((item) => item.amount)).toEqual(["40.00", "85.00"]);
  });

  it.each(["Did I spend 50 on lunch?", "10-50 on lunch", "I'll spend 50 on lunch tomorrow", "50 or so on lunch, I think"])("changes nothing when the payment isn't certain (%s)", async (text) => {
    const state = setup(() => log(lunch("50.00")));
    await logged(state);
    expect((await say(state, text)).actionId).toBeUndefined();
    expect(await rows(state)).toMatchObject([{ category: "Money out" }]);
  });

  it.each(["maybe 50 on food", "no idea, ask me in 5 minutes", "not sure, 2 things", "maybe 50 of it was a gift", "100 on food and 25 on taxi"])("doesn't spend a model call on a reply that can't settle the payment (%s)", async (text) => {
    const state = setup();
    const source = await state.payment(1, { direction: "out" });
    await state.notice(source);
    expect((await say(state, text)).text).toContain("leave this uncategorised");
    expect(state.interpret).not.toHaveBeenCalled();
    expect((await state.bank.getMessage(state.owner.profileId, source.id))?.status).toBe("needs_label");
  });
});
