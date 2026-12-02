import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { AiError } from "@/lib/errors";
import { MemoryLoanStore } from "@/lib/finance/loans";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { withNumeralAmounts } from "@/lib/finance/word-amounts";
import { MemoryLearningLog } from "@/lib/learning/log";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

// "spent twenty on lunch" used to get "I couldn't read that reliably": the amount was in words.
const NOW = new Date("2026-12-02T14:00:00.000Z");

async function say(text: string) {
  const store = new MemoryFinanceStore();
  const owner = profile(42);
  // The model isn't needed for a plain spend; when it is reached here, it can't read the message.
  const interpret = vi.fn(async () => { throw new AiError("invalid", "unreadable"); });
  const deps: StudioDeps = {
    settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
    store, messages: new MemoryMessageLog(), bank: new MemoryBankStore(), loans: new MemoryLoanStore(), learning: new MemoryLearningLog(), interpret, now: () => NOW,
    createId: () => "7a1b2c3d-9999-4999-8999-000000000077", createActionId: () => "word-amount-action",
  };
  const result = await handleProfileTurn(owner, { text, clientId: "6f0a3c2e-7777-4777-8777-000000000001" }, deps);
  const saved = (await store.listTransactions(owner.profileId)).filter((row) => row.status === "active");
  return { result, saved, interpret };
}

describe("amounts written in words", () => {
  it.each([
    ["spent twenty on lunch", "20.00", "GHS"],
    ["spent twenty five cedis on lunch", "25.00", "GHS"],
    ["spent twenty-five on lunch", "25.00", "GHS"],
    ["spent ninety nine on airtime", "99.00", "GHS"],
    ["spent a hundred on lunch", "100.00", "GHS"],
    ["spent one hundred and fifty on rent", "150.00", "GHS"],
    ["spent 2 hundred on transport", "200.00", "GHS"],
    ["spent two thousand on rent", "2000.00", "GHS"],
    ["spent three thousand five hundred on rent", "3500.00", "GHS"],
    ["spent twelve and a half on lunch", "12.50", "GHS"],
    ["paid forty for airtime", "40.00", "GHS"],
  ])("%s → %s %s", async (text, amount, currency) => {
    const { saved, result } = await say(text);
    expect(result.text).not.toMatch(/couldn't read/i);
    expect(saved.map((row) => [row.amount, row.currency])).toEqual([[amount, currency]]);
  });

  it("reads a foreign amount in words the same way, onto the usual confirm card, and keeps the message as typed", async () => {
    const { result, saved } = await say("spent twenty dollars on lunch");
    expect(saved).toEqual([]);
    expect(result.text).toMatch(/paid USD 20\.00/);
    expect(result.messages?.[0]?.body).toBe("spent twenty dollars on lunch");
  });

  it.each([
    "two coffees",
    "paid one of my bills",
    "spent three days in Kumasi",
    "I have two kids",
  ])("leaves numbers that aren't an amount alone: %s", (text) => {
    expect(withNumeralAmounts(text)).toBe(text);
  });

  it("says the amount was the problem, with an example written with a number", async () => {
    const { result, saved } = await say("spent loads on lunch");
    expect(saved).toEqual([]);
    expect(result.text).toMatch(/amount/i);
    expect(result.text).toMatch(/Spent GH₵\d+ on lunch/);
  });
});
