import { expect, it } from "vitest";
import { interpretWithContext } from "@/lib/finance/context";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { TransactionRecord } from "@/lib/finance/types";
import { profile } from "./helpers";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const row = (id: number, amount: string, category: string): TransactionRecord => ({
  rowNumber: id, transactionId: `7a1b2c3d-5555-4555-8555-${String(id).padStart(12, "0")}`, createdAt: "2026-11-20T12:00:00.000Z", transactionDate: "2026-11-20",
  userId: "42", type: "expense", amount, currency: "GHS", category, description: category, paymentMethod: "", notes: "", status: "active", updatedAt: "2026-11-20T12:00:00.000Z", sourceUpdateId: `t:${id}`,
});

async function snapshot(rows: TransactionRecord[]) {
  const store = new MemoryFinanceStore();
  for (const item of rows) await store.appendTransaction(item);
  // No model: the reader is a stub. Only the cue the app builds for it is read.
  const result = await interpretWithContext({ text: "hello there", profile: profile(42), store, now: NOW, channel: "web" as never, interpret: async () => ({ type: "chat", message: "Hi." }) as never });
  return result.cue.snapshot;
}

it("what the app tells the model about today, after 500 went into savings today", async () => {
  const saved = await snapshot([row(1, "500.00", "Savings")]), food = await snapshot([row(1, "500.00", "Food")]);
  expect(saved).not.toContain("nothing logged today yet");
  expect(saved).toContain("nothing spent today yet, GH₵500.00 put aside today");
  expect(food).toContain("GH₵500.00 spent today across 1 expenses");
});
