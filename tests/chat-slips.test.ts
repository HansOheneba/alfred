import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { talksOfSaving, voiceDelivery } from "@/lib/ai/voice";
import { chatSlip, converse } from "@/lib/conversation/turn";
import type { ActionContext } from "@/lib/finance/action-router";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { decidePending } from "@/lib/finance/pending";
import type { FinanceAction } from "@/lib/finance/schemas";
import { profile } from "./helpers";

const now = new Date("2026-11-30T23:23:00.000Z");

function setup() {
  const store = new MemoryFinanceStore();
  let sequence = 0;
  const ctx: ActionContext = {
    profile: profile(), store, now, updateId: 17, chatId: 0,
    confirmTransactions: "auto", pendingTtlMs: 900_000,
    createId: () => `8f02f5de-1111-4111-8111-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `action${++sequence}`,
  };
  return { store, ctx, messages: new MemoryMessageLog() };
}

const chat = (message: string): FinanceAction => ({ type: "chat", message, topic: "money" });
const gum: FinanceAction = {
  type: "create_transaction", explicit: true,
  transactions: [{ transaction_type: "expense", amount: "7.00", currency: "GHS", category: "Food", description: "Gum", date: "2026-11-30", payment_method: "", notes: "" }],
} as FinanceAction;

describe("talk of saving in a chat reply", () => {
  it.each([
    "Got it. Nothing's been saved for the GH₵7.00 gum yet, so say the word and I'll record it.",
    "Thanks, I'll record the GH₵7.00 gum now and file it under Food.",
    "The trotro GH₵4.00 is already recorded under Transport today.",
    "Your groceries GH₵85.00 under Food are recorded for today.",
    "I've logged it.",
  ])("is caught: %s", (text) => {
    expect(talksOfSaving(text)).toBe(true);
  });

  it.each([
    "15% of your monthly income would be GH₵750.00, going by the GH₵5,000.00 you've got on record.",
    "That's 4. Sums are a bit outside my usual line.",
    "I'm sorry you're feeling this way. Are you safe right now?",
  ])("leaves ordinary replies alone: %s", (text) => {
    expect(talksOfSaving(text)).toBe(false);
  });
});

describe("a chat reply that says it saved, or makes up a total", () => {
  it("reads the message again, so the spend gets its real card", async () => {
    const { store, ctx, messages } = setup();
    const interpret = vi.fn()
      .mockResolvedValueOnce(chat("Got it. Nothing's been saved for the GH₵7.00 gum yet, so say the word and I'll record it."))
      .mockResolvedValueOnce(gum);
    const card = await converse("spent 7 on gum", ctx, { store, messages, interpret, createId: ctx.createId }, { channel: "web" });
    expect(interpret).toHaveBeenCalledTimes(2);
    expect(interpret.mock.calls[1][0].text).toContain("Note from the app, not the person");
    expect(card.kind).toBe("confirm");
    if (card.kind === "confirm") await decidePending({ decision: "confirm", actionId: card.actionId, chatId: null }, ctx);
    expect((await store.listTransactions(ctx.profile.profileId)).map((row) => row.description)).toEqual(["Gum"]);
  });

  it("says plainly that nothing was saved when the second reading slips too", async () => {
    const { store, ctx, messages } = setup();
    const interpret = vi.fn(async () => chat("Thanks, I'll record the GH₵7.00 gum now and file it under Food."));
    const reply = await converse("yes", ctx, { store, messages, interpret, createId: ctx.createId }, { channel: "web" });
    expect(interpret).toHaveBeenCalledTimes(2);
    expect(reply.text).toBe("Nothing was saved from that. Tell me the amount and what it was for.");
    expect(await store.listTransactions(ctx.profile.profileId)).toEqual([]);
  });

  it("asks again when a total isn't in the records, and never shows the made-up one", async () => {
    const { store, ctx, messages } = setup();
    const interpret = vi.fn(async (_request: { text: string }) => chat("Your spending for the month is GH₵1,138.36."));
    const reply = await converse("how am I doing?", ctx, { store, messages, interpret, createId: ctx.createId }, { channel: "web" });
    expect(interpret).toHaveBeenCalledTimes(2);
    expect(interpret.mock.calls[1][0].text).toContain("get_spending_summary");
    expect(reply.text).not.toContain("1,138.36");
  });

  it("doesn't spend a second call on numbers that aren't money", async () => {
    const { store, ctx, messages } = setup();
    const interpret = vi.fn(async () => chat("That's 4. Sums are a bit outside my usual line."));
    const reply = await converse("what's 2+2?", ctx, { store, messages, interpret, createId: ctx.createId }, { channel: "web" });
    expect(interpret).toHaveBeenCalledTimes(1);
    expect(reply.text).toContain("That's 4");
  });

  it("lets a reply quote an amount the person typed as shorthand", () => {
    expect(chatSlip(chat("A GH₵15,000.00 phone is a big step."), "Should I buy a new iPhone for 15k?\n15000.00")).toBeNull();
  });
});

describe("rewording a reply", () => {
  it("accepts an amount the person wrote as shorthand, like 15k", async () => {
    const voice = vi.fn(async () => "Spending GH₵15,000 on a phone would take most of what's left this month.");
    const delivery = await voiceDelivery(voice, { type: "get_financial_overview" } as FinanceAction, { kind: "text", text: "Left over: GH₵4,330.28" }, {
      userText: "Should I buy a new iPhone for 15k?", profile: profile(), channel: "web",
    });
    expect(delivery.kind === "text" && delivery.text).toContain("GH₵15,000");
    expect(voice).toHaveBeenCalledTimes(1);
  });
});
