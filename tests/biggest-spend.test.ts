import { describe, expect, it } from "vitest";
import { AiError } from "@/lib/errors";
import { handleAction } from "@/lib/finance/action-router";
import { basicQuestion } from "@/lib/finance/basic-questions";
import { interpretWithContext } from "@/lib/finance/context";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import type { TransactionRecord } from "@/lib/finance/types";
import { profile } from "./helpers";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const row = (id: number, date: string, amount: string, category: string, description: string): TransactionRecord => ({
  rowNumber: id, transactionId: `7a1b2c3d-6666-4666-8666-${String(id).padStart(12, "0")}`, createdAt: `${date}T12:00:00.000Z`, transactionDate: date,
  userId: "42", type: "expense", amount, currency: "GHS", category, description, paymentMethod: "", notes: "", status: "active", updatedAt: `${date}T12:00:00.000Z`, sourceUpdateId: `t:${id}`,
});

/** Asks the way the chat does, with a model that can't be read, so only an answer from the books gets through. */
async function ask(text: string) {
  const store = new MemoryFinanceStore();
  for (const item of [
    row(1, "2026-11-03", "25.00", "Food", "Waakye"),
    row(2, "2026-11-12", "30.00", "Food", "Jollof and chicken"),
    row(3, "2026-11-14", "40.00", "Savings", "Moved to savings"),
    row(4, "2026-10-30", "90.00", "Food", "Last month's feast"),
  ]) await store.appendTransaction(item);
  let modelCalls = 0;
  const interpret = async (): Promise<InterpretedAction> => {
    modelCalls += 1;
    throw new AiError("invalid", "unreadable");
  };
  const read = await interpretWithContext({ text, profile: profile(42), store, now: NOW, channel: "web" as never, interpret });
  const reply = await handleAction(read.action as never, {
    profile: profile(42), store, now: NOW, updateId: 1, chatId: 1, confirmTransactions: "auto", pendingTtlMs: 60_000,
    createId: () => "3f2a1c4e-1111-4111-8111-111111111399", createActionId: () => "a1",
  } as never);
  return { text: reply.text ?? "", modelCalls };
}

describe("asking for the biggest spend", () => {
  for (const text of [
    "biggest spend this month",
    "what is my biggest spend this month",
    "what's my biggest spend this month?",
    "largest expense this month",
    "biggest spend",
    "My biggest purchase this month",
  ]) {
    it(`"${text}" names the biggest spend this month from the books`, async () => {
      const { text: reply, modelCalls } = await ask(text);
      expect(reply).not.toMatch(/couldn't read that/i);
      expect(reply.split("\n")[0]).toMatch(/GH₵30\.00/);
      expect(reply.split("\n")[0]).toMatch(/Jollof and chicken/);
      expect(reply.split("\n")[0]).toMatch(/Food/);
      expect(reply.split("\n")[0]).toMatch(/12 Nov 2026/);
      expect(reply).not.toMatch(/Savings|Moved to savings|feast/);
      expect(modelCalls).toBe(0);
    });
  }

  it("goes by the month they name", async () => {
    const { text: reply } = await ask("biggest spend last month");
    expect(reply.split("\n")[0]).toMatch(/GH₵90\.00/);
    expect(reply).not.toMatch(/Jollof/);
  });

  it("leaves questions the rule can't answer whole to the model", () => {
    expect(basicQuestion("biggest spend on food this month")).toBeNull();
    expect(basicQuestion("biggest spending category")).toBeNull();
    expect(basicQuestion("biggest spend since march")).toBeNull();
  });
});
