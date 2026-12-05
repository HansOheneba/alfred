import { describe, expect, it } from "vitest";

import { createLookup } from "@/lib/conversation/lookups";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { profile } from "./helpers";

/** Staging on 5 Dec 2026: a GH₵1.00 refund confirmed in chat, beside two GH₵1.00 MoMo credits. */
async function books() {
  const store = new MemoryFinanceStore();
  const owner = profile(42);
  const add = (id: number, type: "income" | "expense", amount: string, category: string, description: string) => store.appendTransaction({
    transactionId: `7a1b2c3d-9999-4999-8999-${String(id).padStart(12, "0")}`, createdAt: "2026-12-05T06:25:20.000Z", transactionDate: "2026-12-05", userId: owner.profileId, type,
    amount, currency: "GHS", category, description, paymentMethod: "", notes: "", status: "active", updatedAt: "2026-12-05T06:25:20.000Z", sourceUpdateId: `t:${id}`,
  });
  await add(6, "income", "1.00", "Money in", "From Credit.Inv");
  await add(8, "expense", "50.00", "Food", "Lunch");
  await add(9, "income", "1.00", "Refund", "Refund");
  const look = async (text: string) => (await createLookup({ store }, owner)([{ tool: "transactions", text }]))[0].lines;
  return { look };
}

describe("looking up a payment by the words people use for it", () => {
  it("finds \"the 1 cedi refund\"", async () => {
    const { look } = await books();
    const lines = await look("The 1 cedi refund");
    expect(lines[0]).toBe("1 matching transaction.");
    expect(lines).toContain("2026-12-05 · income · GH₵1.00 · Refund · Refund");
  });

  it("reads an amount however it's written", async () => {
    const { look } = await books();
    for (const text of ["refund 1", "GH₵1.00 refund", "1.00 cedis refund", "GHS 1 refund"]) expect((await look(text))[0], text).toBe("1 matching transaction.");
    expect((await look("1.00"))[0]).toBe("2 matching transactions.");
  });

  it("still leaves out payments of another amount", async () => {
    const { look } = await books();
    expect((await look("2 cedi refund"))[0]).toBe("0 matching transactions.");
    expect((await look("lunch 50"))[0]).toBe("1 matching transaction.");
  });
});
