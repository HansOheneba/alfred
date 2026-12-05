import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import type { InterpretRequest } from "@/lib/ai/model";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { keepsFacts } from "@/lib/ai/voice";
import { createLookup } from "@/lib/conversation/lookups";
import { derivedFigures, plainFindings } from "@/lib/conversation/turn";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { MemoryLoanStore } from "@/lib/finance/loans";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { MemoryLearningLog } from "@/lib/learning/log";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

const NOW = new Date("2026-11-05T14:00:00.000Z");

async function books() {
  const store = new MemoryFinanceStore();
  const owner = profile(42);
  const add = (id: number, date: string, amount: string, category: string, description: string, userId = owner.profileId) => store.appendTransaction({
    transactionId: `7a1b2c3d-9999-4999-8999-${String(id).padStart(12, "0")}`, createdAt: `${date}T12:00:00.000Z`, transactionDate: date, userId, type: "expense",
    amount, currency: "GHS", category, description, paymentMethod: "", notes: "", status: "active", updatedAt: `${date}T12:00:00.000Z`, sourceUpdateId: `t:${id}`,
  });
  await add(1, "2026-10-05", "187.60", "Food", "Shoprite groceries");
  await add(2, "2026-10-21", "95.00", "Food", "Shoprite snacks");
  await add(3, "2026-09-14", "212.40", "Food", "Shoprite groceries");
  await add(4, "2026-10-09", "500.00", "Food", "Shoprite party", "someone-else");
  return { store, owner };
}

describe("lookup tools", () => {
  it("finds money in by \"received\", even when the row is labelled Income/Other", async () => {
    const { store, owner } = await books();
    await store.appendTransaction({
      transactionId: "7a1b2c3d-9999-4999-8999-000000000050", createdAt: "2026-10-12T12:00:00.000Z", transactionDate: "2026-10-12", userId: owner.profileId, type: "income",
      amount: "400.00", currency: "GHS", category: "Other", description: "Other", paymentMethod: "", notes: "", status: "active", updatedAt: "2026-10-12T12:00:00.000Z", sourceUpdateId: "t:50",
    });
    const [received] = await createLookup({ store }, owner)([{ tool: "transactions", text: "received", from: "2026-10-01", to: "2026-10-31" }]);
    expect(received.lines[0]).toBe("1 matching transaction.");
    expect(received.lines).toContain("Total income: GH₵400.00");
    const [spent] = await createLookup({ store }, owner)([{ tool: "transactions", text: "spent at shoprite", from: "2026-10-01", to: "2026-10-31" }]);
    expect(spent.lines[0]).toBe("2 matching transactions.");
  });

  it("find older transactions by word and date, with a total, for this person only", async () => {
    const { store, owner } = await books();
    const [result] = await createLookup({ store }, owner)([{ tool: "transactions", text: "shoprite", from: "2026-10-01", to: "2026-10-31" }]);
    expect(result.lines[0]).toBe("2 matching transactions.");
    expect(result.lines).toContain("Total expense: GH₵282.60");
    expect(result.lines.join("\n")).not.toContain("500.00");
  });
});

describe("a question that needs a lookup", () => {
  async function play(final: (request: InterpretRequest) => InterpretedAction) {
    const { store, owner } = await books();
    const seen: InterpretRequest[] = [];
    const learning = new MemoryLearningLog();
    const interpret = vi.fn(async (request: InterpretRequest): Promise<InterpretedAction> => {
      seen.push(request);
      return request.lookups?.length ? final(request) : { type: "look_up", queries: [{ tool: "transactions", text: "shoprite", category: null, type: "expense", from: "2026-10-01", to: "2026-10-31", person: null }] };
    });
    const deps: StudioDeps = {
      settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
      store, messages: new MemoryMessageLog(), bank: new MemoryBankStore(), loans: new MemoryLoanStore(), learning, interpret, now: () => NOW,
      createId: () => "7a1b2c3d-9999-4999-8999-000000000099", createActionId: () => "lookup-action",
    };
    const result = await handleProfileTurn(owner, { text: "How much did I spend at Shoprite in October?", clientId: "6f0a3c2e-3333-4333-8333-000000000001" }, deps);
    return { result, seen, learning };
  }

  it("looks up, then answers from the results", async () => {
    const { result, seen, learning } = await play(() => ({ type: "chat", message: "You spent GH₵282.60 at Shoprite in October.", topic: "money" }));
    expect(seen).toHaveLength(2);
    expect(seen[1].lookups?.[0].lines).toContain("Total expense: GH₵282.60");
    expect(result.text).toBe("You spent GH₵282.60 at Shoprite in October.");
    expect(learning.traces[0].actions).toEqual(["look_up:transactions:2", "chat"]);
  });

  it("shows the results plainly when the answer invents a figure", async () => {
    const { result } = await play(() => ({ type: "chat", message: "You spent GH₵310.00 at Shoprite in October.", topic: "money" }));
    expect(result.text).toBe("From 1 Oct to 31 Oct, you spent GH₵282.60.");
  });

  it("keeps a comparison's gap and percent change, which come from the totals", () => {
    const lines = ["3 matching transactions.", "Total expense: GH₵300.00", "2 matching transactions.", "Total expense: GH₵250.00"];
    const source = [...lines, derivedFigures(lines)].join("\n");
    expect(keepsFacts("You spent GH₵300.00 this month, GH₵50.00 more than last month's GH₵250.00 (up 20%).", source)).toBe(true);
    expect(keepsFacts("You spent GH₵70.00 more this month.", source)).toBe(false);
  });

  it("says a comparison's results in sentences, never as raw rows", () => {
    const text = plainFindings([
      { query: "transactions, expense, 2026-11-01 to 2026-11-30", lines: ["1 matching transaction.", "Total expense: GH₵300.00", "2026-11-03 · expense · GH₵300.00 · Food · Lunch"] },
      { query: "transactions, expense, 2026-10-01 to 2026-10-31", lines: ["0 matching transactions."] },
    ]);
    expect(text).toBe("From 1 Nov to 30 Nov, you spent GH₵300.00. From 1 Oct to 31 Oct, nothing matched.");
  });

  it("stops looking after two rounds and asks instead", async () => {
    const { result, seen } = await play(() => ({ type: "look_up", queries: [{ tool: "notes", text: "x", category: null, type: null, from: null, to: null, person: null }] }));
    expect(seen).toHaveLength(3);
    expect(result.text).toContain("Can you tell me a bit more");
  });
});
