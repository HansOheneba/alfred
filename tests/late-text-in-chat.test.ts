// Telling Alfred an automation alert wasn't a real payment, and answering its question with an amount.
import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import type { InterpretRequest } from "@/lib/ai/model";
import { disputesPayment } from "@/lib/bank/notice-policy";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { simpleLog } from "@/lib/finance/simple-log";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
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
    const notice = await state.messages.append({ ownerId: state.owner.profileId, role: "assistant", channel: "web", body: "Moved GH₵100.00 from ECG PowerApp to MoMo · Your own money, not spending or income.",
      clientId: `payment-notice-${message.id}`, intent: "automation:transfer", paymentNotice: { bankMessageId: message.id, requiresPurpose: false } });
    const reply = await handleProfileTurn(state.owner, { text, clientId: "dispute", replyToPayment: notice.paymentNotice }, state.deps);
    expect(reply.text).toBe("That one was only your own money moving, so it isn't in your spending or income. There's nothing to remove.");
    expect(state.interpret).not.toHaveBeenCalled();
    expect(await state.store.listTransactions(state.owner.profileId)).toEqual([]);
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
