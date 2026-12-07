// Telling Alfred an automation alert wasn't a real payment, and answering its question with an amount.
import { describe, expect, it, vi } from "vitest";

import { chatChoiceSchema } from "@/lib/accounts/chat-request";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import type { InterpretRequest } from "@/lib/ai/model";
import { disputesPayment } from "@/lib/bank/notice-policy";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { simpleLog } from "@/lib/finance/simple-log";
import { handleProfileTurn, openChoices, type StudioDeps } from "@/lib/studio/handle";
import { findLookalike, lookalikeQuestion } from "@/lib/bank/lookalikes";
import { expense, profile } from "./helpers";

const NOW = new Date("2026-12-05T10:02:00.000Z");

function setup() {
  const owner = profile(42);
  const bank = new MemoryBankStore();
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  const interpret = vi.fn(async (_request: InterpretRequest): Promise<InterpretedAction> => ({ type: "chat", message: "Which one?" }));
  let sequence = 0, cards = 0;
  const deps: StudioDeps = {
    settings: {
      ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto",
    },
    bank, store, messages, interpret, now: () => NOW,
    createId: () => `7a1b2c3d-4444-4444-8444-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `late-text-${++cards}`,
  };
  return { owner, bank, store, messages, interpret, deps };
}

/** An alert the automation logged as money out, and the notice Chat showed for it. */
async function loggedAlert(state: ReturnType<typeof setup>) {
  const message = (await state.bank.insertMessage({
    ownerId: state.owner.profileId, source: "other", channel: "shortcut", externalId: null, direction: "out", kind: "payment",
    amount: "1.00", fee: "0.00", currency: "GHS", counterparty: "ECG PowerApp", balance: null,
    occurredAt: new Date(NOW.getTime() - 120_000).toISOString(), status: "recorded", raw: "Fictional provider alert", textHash: "fictional-alert",
  }))!;
  const entry = await state.store.appendTransaction(expense({ amount: "1.00", category: "Money out", description: "Electricity", transactionDate: "2026-12-05", sourceUpdateId: `bank:${message.id}` }));
  await state.bank.updateMessage(state.owner.profileId, message.id, { transactionId: entry.transactionId });
  const notice = await state.messages.append({ ownerId: state.owner.profileId, role: "assistant", channel: "web", body: "I picked up a possible outgoing payment alert for GH₵1.00 to ECG PowerApp.",
    clientId: `payment-notice-${message.id}`, intent: "automation:outgoing-payment", paymentNotice: { bankMessageId: message.id, requiresPurpose: false } });
  return { message, entry, notice };
}

describe("saying an alert wasn't a real payment", () => {
  it.each([
    "It's a late SMS notification not an actual payment that came through. Please correct it.",
    "that payment never went through",
    "this was already logged",
    "remove it",
  ])("offers to remove exactly the entry that alert logged: %s", async (text) => {
    const state = setup();
    const { entry, notice } = await loggedAlert(state);
    const reply = await handleProfileTurn(state.owner, { text, clientId: "dispute", replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.text).toContain("Electricity");
    expect(reply.text).toContain("GH₵1.00");
    expect(reply.actionId).toBeTruthy();
    expect(state.interpret).not.toHaveBeenCalled();
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([expect.objectContaining({ transactionId: entry.transactionId, status: "active" })]);
    const yes = await handleProfileTurn(state.owner, { decision: "confirm", actionId: reply.actionId!, clientId: "dispute-yes" }, state.deps);
    expect(yes.ledgerChanged).toBe(true);
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([expect.objectContaining({ transactionId: entry.transactionId, status: "deleted" })]);
  });

  it.each(["Delete that record.", "It's a late payment notice"])("says plainly there is nothing to remove after a transfer between your own money: %s", async (text) => {
    const state = setup();
    const message = (await state.bank.insertMessage({
      ownerId: state.owner.profileId, source: "other", channel: "shortcut", externalId: null, direction: "out", kind: "transfer_own",
      amount: "100.00", fee: "0.00", currency: "GHS", counterparty: "ECG PowerApp", balance: null,
      occurredAt: new Date(NOW.getTime() - 120_000).toISOString(), status: "transfer", raw: "Fictional provider alert", textHash: "fictional-transfer",
    }))!;
    const notice = await state.messages.append({ ownerId: state.owner.profileId, role: "assistant", channel: "web", body: "Moved GH₵100.00 from ECG PowerApp to MoMo · Transfer between your accounts.",
      clientId: `payment-notice-${message.id}`, intent: "automation:transfer", paymentNotice: { bankMessageId: message.id, requiresPurpose: false } });
    const reply = await handleProfileTurn(state.owner, { text, clientId: "dispute", replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.text).toBe("That one was only your own money moving, so it isn't in your spending or income. There's nothing to remove.");
    expect(state.interpret).not.toHaveBeenCalled();
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
  });

  it("hears a payment called a duplicate or late in everyday words", () => {
    for (const text of ["oh no this payment was a duplicate", "that was a duplicate", "that one is a late payment", "this was an old payment", "it came twice", "that was a duplicate of an earlier one"]) expect(disputesPayment(text)).toBe(true);
    for (const text of ["I bought a duplicate key", "how is my month?", "that was a transfer between my accounts"]) expect(disputesPayment(text)).toBe(false);
  });

  it("reads ordinary replies about a payment as something else", () => {
    for (const text of ["it was for electricity", "yes", "spent 30 on lunch", "that's right", "what was this?"]) expect(disputesPayment(text)).toBe(false);
  });
});

describe("answering Alfred's question with an amount", () => {
  it("never reads a currency and an amount as a thing bought", () => {
    for (const text of ["GHC 1.00", "GHS 50", "1.00 cedis", "₵5"]) expect(simpleLog(text, "GHS")).toBeNull();
    expect(simpleLog("airtime 5", "GHS")).toMatchObject({ item: "Airtime", amount: "5.00" });
  });
});

describe("a text that may repeat an earlier one", () => {
  async function twice(state: ReturnType<typeof setup>) {
    const sent = async (minutesAgo: number, hash: string) => {
      const message = (await state.bank.insertMessage({
        ownerId: state.owner.profileId, source: "momo", channel: "shortcut", externalId: null, direction: "out", kind: "payment",
        amount: "25.00", fee: "0.00", currency: "GHS", counterparty: "AKUA SAMPLE", balance: null,
        occurredAt: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(), status: "recorded", raw: "Fictional alert", textHash: hash,
      }))!;
      const entry = await state.store.appendTransaction(expense({ transactionId: `7a1b2c3d-5555-4555-8555-00000000000${hash === "first" ? 1 : 2}`, amount: "25.00", category: "Money out", description: "Akua Sample", transactionDate: "2026-12-05", sourceUpdateId: `bank:${message.id}` }));
      await state.bank.updateMessage(state.owner.profileId, message.id, { transactionId: entry.transactionId });
      return { message, entry };
    };
    const first = await sent(300, "first"), late = await sent(1, "late");
    const open = (await findLookalike(state.bank, state.owner.profileId, late.message.id))!;
    const question = lookalikeQuestion(open, state.owner.timezone);
    const notice = await state.messages.append({ ownerId: state.owner.profileId, role: "assistant", channel: "web", body: `Logged GH₵25.00 to AKUA SAMPLE · Money out. ${question.text}`,
      clientId: "late-notice", intent: "automation:outgoing-payment", paymentNotice: { bankMessageId: late.message.id, requiresPurpose: false } });
    return { first, late, notice, question };
  }

  it("asks with Same one and Separate payment, and Same one counts it once", async () => {
    const state = setup();
    const { first, late, notice, question } = await twice(state);
    expect(question.text).toMatch(/^Is this the same payment as the GH₵25\.00 to AKUA SAMPLE at \d{1,2}:\d{2} [ap]m\?$/);
    const choices = await openChoices(state.owner, state.deps, notice);
    expect(choices.flat().map((item) => item.label)).toEqual(["Same one", "Separate payment"]);
    // The web app sends what it is offered: every button must pass its check.
    for (const item of choices.flat()) expect(chatChoiceSchema.safeParse({ choice: item.choice, clientId: "6f1b2c3d-4444-4444-8444-000000000009" }).success).toBe(true);
    const reply = await handleProfileTurn(state.owner, { choice: choices[0][0].choice!, clientId: "same" }, state.deps);
    expect(reply.text).toBe("Got it. The GH₵25.00 is only counted once.");
    expect(state.interpret).not.toHaveBeenCalled();
    const entries = await state.store.listTransactions(state.owner.profileId);
    expect(entries.find((item) => item.transactionId === first.entry.transactionId)?.status).toBe("active");
    expect(entries.find((item) => item.transactionId === late.entry.transactionId)?.status).toBe("deleted");
    expect(await openChoices(state.owner, state.deps, notice)).toEqual([]);
  });

  it("settles Same one inside the person's bank-text lock, so a new text can't land halfway", async () => {
    const state = setup();
    const { notice } = await twice(state);
    let inLock = false;
    const writes: boolean[] = [];
    const update = state.store.updateTransaction.bind(state.store);
    state.store.updateTransaction = async (...args) => { writes.push(inLock); return update(...args); };
    const locked: string[] = [];
    state.deps.bankLock = async <T,>(owner: string, work: () => Promise<T>) => { locked.push(owner); inLock = true; try { return await work(); } finally { inLock = false; } };
    const choices = await openChoices(state.owner, state.deps, notice);
    await handleProfileTurn(state.owner, { choice: choices[0][0].choice!, clientId: "locked" }, state.deps);
    expect(locked).toEqual([state.owner.profileId]);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every(Boolean)).toBe(true);
  });

  it("never asks about two texts from one provider with different transaction IDs", async () => {
    const state = setup();
    const sent = async (minutesAgo: number, id: string) => {
      const message = (await state.bank.insertMessage({
        ownerId: state.owner.profileId, source: "momo", channel: "shortcut", externalId: id, direction: "in", kind: "payment",
        amount: "1.00", fee: "0.00", currency: "GHS", counterparty: "Credit.Inv", balance: null,
        occurredAt: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(), status: "recorded", raw: "Fictional alert", textHash: id,
      }))!;
      await state.bank.updateMessage(state.owner.profileId, message.id, { transactionId: `7a1b2c3d-6666-4666-8666-00000000000${minutesAgo === 60 ? 1 : 2}` });
      return message;
    };
    await sent(60, "95445003308");
    const late = await sent(1, "95448152230");
    expect(await findLookalike(state.bank, state.owner.profileId, late.id)).toBeNull();
  });

  it("never asks whether a late bank debit is the same payment as money out of another account", async () => {
    const state = setup();
    const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString();
    // Hubtel to MoMo in the afternoon, already joined as the person's own money.
    await state.bank.insertMessage({
      ownerId: state.owner.profileId, source: "hubtel", channel: "shortcut", externalId: null, direction: "out", kind: "transfer_own",
      amount: "10.00", fee: "0.00", currency: "GHS", counterparty: "Hubtel wallet", balance: null,
      occurredAt: at(7), status: "transfer", raw: "Fictional Hubtel withdrawal", textHash: "hubtel-out",
    });
    // Absa's debit for an evening purchase, arriving the next morning with its own date.
    const absa = (await state.bank.insertMessage({
      ownerId: state.owner.profileId, source: "absa", channel: "shortcut", externalId: null, direction: "out", kind: "payment",
      amount: "10.00", fee: "0.00", currency: "GHS", counterparty: "", balance: "411.16",
      occurredAt: at(0.5), status: "recorded", raw: "Fictional Absa debit", textHash: "absa-out",
    }))!;
    await state.bank.updateMessage(state.owner.profileId, absa.id, { transactionId: "7a1b2c3d-7777-4777-8777-000000000001" });
    expect(await findLookalike(state.bank, state.owner.profileId, absa.id)).toBeNull();
  });

  it("changes nothing for Separate payment", async () => {
    const state = setup();
    const { notice } = await twice(state);
    const choices = await openChoices(state.owner, state.deps, notice);
    const reply = await handleProfileTurn(state.owner, { choice: choices[0][1].choice!, clientId: "separate" }, state.deps);
    expect(reply.text).toBe("Okay, both stay as separate payments.");
    expect((await state.store.listTransactions(state.owner.profileId)).every((item) => item.status === "active")).toBe(true);
  });
});
