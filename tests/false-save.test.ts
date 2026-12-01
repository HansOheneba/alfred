import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import type { InterpretRequest } from "@/lib/ai/model";
import { talksOfSaving } from "@/lib/ai/voice";
import { LIMITS } from "@/lib/config";
import { amountOverLimit } from "@/lib/conversation/amounts-said";
import { converse } from "@/lib/conversation/turn";
import { AiError } from "@/lib/errors";
import type { ActionContext } from "@/lib/finance/action-router";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { profile } from "./helpers";

// A user on web chat (PLN) said "received 5 billion today" and was told "Saved" with nothing written.
const NOW = new Date("2026-12-01T10:00:00.000Z");

function setup() {
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  const owner = profile(42, { currency: "PLN", preferredName: "Clare" });
  let sequence = 0;
  const ctx = (): ActionContext => ({
    profile: owner, store, now: NOW, updateId: ++sequence, chatId: 0,
    confirmTransactions: "auto", pendingTtlMs: 900_000,
    createId: () => `8f02f5de-1111-4111-8111-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `action${++sequence}`,
    rates: async () => ({ PLN: 1 }),
  });
  const say = async (text: string, interpret: (request: InterpretRequest) => Promise<InterpretedAction>) => {
    const reply = await converse(text, ctx(), { store, messages, interpret, createId: () => `id-${++sequence}` }, { channel: "web" });
    await messages.append({ ownerId: owner.profileId, role: "user", body: text, channel: "web" });
    await messages.append({ ownerId: owner.profileId, role: "assistant", body: reply.text, channel: "web" });
    return reply;
  };
  return { store, owner, messages, say };
}

describe("an amount bigger than one payment can hold", () => {
  it("reads words, shorthand and digits, and leaves phone numbers alone", () => {
    expect(amountOverLimit("received 5 trillion today", LIMITS.maxMinor)).toBe(5e12);
    expect(amountOverLimit("got 2tn from the sale", LIMITS.maxMinor)).toBe(2e12);
    expect(amountOverLimit("Shall I save PLN 5,000,000,000,000.00 as income?", LIMITS.maxMinor)).toBe(5e12);
    expect(amountOverLimit("received 999,999,999,999.99", LIMITS.maxMinor)).toBeNull();
    expect(amountOverLimit("budget 5 trillion for rent", LIMITS.maxMinor)).toBe(5e12);
    expect(amountOverLimit("budget 99999999999 for rent", LIMITS.maxMinor)).toBeNull();
    expect(amountOverLimit("send 50 to 0244123456", LIMITS.maxMinor)).toBeNull();
    expect(amountOverLimit("what is 5 billion in dollars", LIMITS.maxMinor)).toBeNull();
  });

  it("says plainly that it can't be saved when the model can't make a card of it", async () => {
    const { store, say } = setup();
    // The model's create_transaction fails the amount schema, so its reply comes back unreadable.
    const interpret = vi.fn(async (): Promise<InterpretedAction> => { throw new AiError("invalid", "amount too large"); });
    const reply = await say("received 5 trillion today", interpret);
    expect(reply.kind).toBe("text");
    expect(reply.text).toMatch(/PLN\s999,999,999,999\.99/);
    expect(reply.text).toContain("Nothing was saved");
    expect(reply.text).not.toMatch(/confirmation/i);
    expect(await store.listPendingActions("42")).toHaveLength(0);
  });

  it("never offers a Confirm or cancel question with no card behind it", async () => {
    const { say } = setup();
    const interpret = vi.fn(async (): Promise<InterpretedAction> => ({ type: "chat", message: "Shall I save PLN 5,000,000,000,000.00 as income for today? Confirm or cancel.", topic: "money" }));
    const reply = await say("received 5 trillion today", interpret);
    expect(reply.text).not.toContain("Confirm or cancel");
    expect(reply.text).toContain("Nothing was saved");
  });

  it("doesn't say Saved to a typed yes after that question", async () => {
    const { store, messages, owner, say } = setup();
    await messages.append({ ownerId: owner.profileId, role: "user", body: "received 5 trillion today", channel: "web" });
    await messages.append({ ownerId: owner.profileId, role: "assistant", body: "Shall I save PLN 5,000,000,000,000.00 as income for today? Confirm or cancel.", channel: "web" });
    const interpret = vi.fn(async (request: InterpretRequest): Promise<InterpretedAction> => request.text.startsWith("Yes, go ahead")
      ? { type: "chat", message: "Saved, Clare: PLN 5,000,000,000.00 came in today as income. That's a big one, so do double-check the amount against your bank.", topic: "money" }
      : { type: "answer_confirmation", decision: "confirm" });
    const reply = await say("uhh confirm", interpret);
    expect(reply.text).not.toMatch(/^Saved/);
    expect(reply.text).toContain("Nothing was saved");
    expect((await store.listTransactions(owner.profileId)).length).toBe(0);
  });
});

describe("a chat reply that opens with Saved", () => {
  it("counts as talk of saving", () => {
    expect(talksOfSaving("Saved, Clare: PLN 50.00 came in today as income.")).toBe(true);
    expect(talksOfSaving("Done, logged.")).toBe(true);
    expect(talksOfSaving("Mitch, I've noted the $20 spent. But first, I want to check on you.")).toBe(true);
    expect(talksOfSaving("All saved!")).toBe(true);
    expect(talksOfSaving("Savings are a good idea.")).toBe(false);
  });

  it("is never shown when nothing was written", async () => {
    const { store, owner, say } = setup();
    const interpret = vi.fn(async (): Promise<InterpretedAction> => ({ type: "chat", message: "Saved, Clare: PLN 50.00 came in today as income.", topic: "money" }));
    const reply = await say("uhh confirm", interpret);
    expect(reply.text).not.toMatch(/\bsaved\b(?! from)/i);
    expect((await store.listTransactions(owner.profileId)).length).toBe(0);
  });
});

describe("a lookup that found nothing", () => {
  it("says so once, in plain words", async () => {
    const { say } = setup();
    const query = { tool: "transactions" as const, text: "", category: null, type: "income" as const, from: "2026-12-01", to: "2026-12-01", person: null };
    const interpret = vi.fn(async (request: InterpretRequest): Promise<InterpretedAction> => (request.lookups?.length ?? 0) >= 2
      ? { type: "chat", message: "You received PLN 5,000,000,000.00 today.", topic: "money" }
      : { type: "look_up", queries: [query] });
    const reply = await say("what did i receive today", interpret);
    expect(reply.text).not.toContain("0 matching transactions");
    expect(reply.text).toBe("I couldn't find anything like that in your records.");
  });
});
