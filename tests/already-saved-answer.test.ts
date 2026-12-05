import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import type { InterpretRequest } from "@/lib/ai/model";
import { converse } from "@/lib/conversation/turn";
import type { ActionContext } from "@/lib/finance/action-router";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { profile } from "./helpers";

// Staging, 5 Dec 2026: "Is it actually saved?" right after GH₵3.00 was saved got
// "I couldn't find that in your records", with the payment in Activity.
const NOW = new Date("2026-12-05T07:02:00.000Z");

async function setup() {
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  const owner = profile(42, { currency: "GHS" });
  await store.appendTransaction({
    transactionId: "8f02f5de-2222-4222-8222-000000000003", createdAt: "2026-12-05T07:01:55.000Z", transactionDate: "2026-12-04", userId: owner.profileId, type: "income",
    amount: "3.00", currency: "GHS", category: "Other", description: "Money received", paymentMethod: "", notes: "", status: "active", updatedAt: "2026-12-05T07:01:55.000Z", sourceUpdateId: "t:3",
  });
  let sequence = 0;
  const ctx = (): ActionContext => ({
    profile: owner, store, now: NOW, updateId: ++sequence, chatId: 0,
    confirmTransactions: "always", pendingTtlMs: 900_000,
    createId: () => `8f02f5de-1111-4111-8111-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `action${++sequence}`,
    rates: async () => ({ GHS: 1 }),
  });
  const say = (text: string, interpret: (request: InterpretRequest) => Promise<InterpretedAction>) =>
    converse(text, ctx(), { store, messages, interpret, createId: () => `id-${++sequence}` }, { channel: "web" });
  return { store, say };
}

/** The model as it behaved on staging: right the first time, then searching once told it can't speak of saving. */
const model = (answer: string) => vi.fn(async (request: InterpretRequest): Promise<InterpretedAction> =>
  request.text.includes("Note from the app")
    ? { type: "look_up", queries: [{ tool: "transactions", text: "money received" }] }
    : { type: "chat", message: answer, topic: "money" });

describe("asking whether a payment is saved", () => {
  it("lets Alfred say yes when that payment is in the records", async () => {
    const { say } = await setup();
    const interpret = model("Yes, it's saved: GH₵3.00 money received yesterday, under Other.");
    const reply = await say("Is it actually saved?", interpret);
    expect(reply.text).toBe("Yes, it's saved: GH₵3.00 money received yesterday, under Other.");
    expect(interpret).toHaveBeenCalledTimes(1);
  });

  it("still stops a save claim for a payment that isn't in the records", async () => {
    const { store, say } = await setup();
    const reply = await say("Is it actually saved?", model("Yes, it's saved: GH₵7.00 money received yesterday."));
    expect(reply.text).not.toContain("it's saved");
    expect(await store.listTransactions("42")).toHaveLength(1);
  });

  it("still stops \"Saved\" for a new payment that happens to match an old amount", async () => {
    const { store, say } = await setup();
    const reply = await say("I received 3 today", model("Saved GH₵3.00 as money in for today."));
    expect(reply.text).not.toMatch(/^Saved/);
    expect(await store.listTransactions("42")).toHaveLength(1);
  });
});
