import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { AiError } from "@/lib/errors";
import { MemoryLoanStore } from "@/lib/finance/loans";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { withNumeralAmounts } from "@/lib/finance/word-amounts";
import { MemoryLearningLog } from "@/lib/learning/log";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

// "spent twenty on lunch" used to get "I couldn't read that reliably": the amount was in words.
const NOW = new Date("2026-12-02T14:00:00.000Z");

const unreadable = (): InterpretedAction => { throw new AiError("invalid", "unreadable"); };
const chat = (): InterpretedAction => ({ type: "chat", message: "Okay.", topic: "money" } as InterpretedAction);
const spend = (amount: string, currency = "GHS"): () => InterpretedAction => () => ({
  type: "create_transaction", explicit: true,
  transactions: [{ transaction_type: "expense", amount, currency, category: "Food", description: "Lunch", date: null, payment_method: null, notes: null }],
} as InterpretedAction);

async function say(text: string, model: () => InterpretedAction = unreadable) {
  const store = new MemoryFinanceStore();
  const owner = profile(42);
  // The model isn't needed for a plain spend; unless a test says otherwise, it can't read the message.
  const interpret = vi.fn(async () => model());
  const deps: StudioDeps = {
    settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
    store, messages: new MemoryMessageLog(), bank: new MemoryBankStore(), loans: new MemoryLoanStore(), learning: new MemoryLearningLog(), interpret, now: () => NOW,
    createId: () => "7a1b2c3d-9999-4999-8999-000000000077", createActionId: () => "word-amount-action",
  };
  const result = await handleProfileTurn(owner, { text, clientId: "6f0a3c2e-7777-4777-8777-000000000001" }, deps);
  const rows = async () => (await store.listTransactions(owner.profileId)).filter((row) => row.status === "active").map((row) => [row.amount, row.currency]);
  const confirm = async () => {
    await handleProfileTurn(owner, { decision: "confirm", actionId: result.actionId!, clientId: "confirm-word-amount-action" }, deps);
    return rows();
  };
  return { result, saved: await rows(), confirm, interpret };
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
  ])("%s → %s %s, saved only after Confirm", async (text, amount, currency) => {
    const { saved, result, confirm } = await say(text);
    expect(result.text).not.toMatch(/couldn't read/i);
    expect(result.actionId).toBeTruthy();
    expect(saved).toEqual([]);
    expect(await confirm()).toEqual([[amount, currency]]);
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

  // "Two cedis fifty" is 2.50: the words are left for the model rather than saved as 2.00 by rule.
  it.each([
    ["spent two cedis fifty on water", "2.50"],
    ["paid five cedis fifty for transport", "5.50"],
    ["spent twelve cedis fifty on lunch", "12.50"],
    ["paid three cedis twenty for bread", "3.20"],
  ])("never saves only the cedis of %s", async (text, amount) => {
    const { result, saved } = await say(text, spend(amount));
    expect(saved.filter(([saidAmount]) => saidAmount !== amount)).toEqual([]);
    expect(result.text).toContain(`GH₵${amount}`);
  });

  it("reads pounds of rice as a weight, not money", async () => {
    const { result, saved } = await say("bought two pounds of rice", chat);
    expect(saved).toEqual([]);
    expect(result.text).not.toMatch(/GBP|£/);
  });

  it.each([
    ["spent fifty quid on lunch", "GBP"],
    ["spent twenty bucks on lunch", "USD"],
    ["spent five hundred shillings on lunch", "KES"],
  ])("never saves %s in cedis", async (text, currency) => {
    const { saved } = await say(text, spend(text.match(/fifty/) ? "50.00" : text.match(/twenty/) ? "20.00" : "500.00", currency));
    expect(saved.filter(([, saidIn]) => saidIn === "GHS")).toEqual([]);
  });

  it.each(["I spent two at the gym", "spent one in the morning", "I spent two in Kumasi", "spent two hours at the gym"])("does not turn a count into money: %s", async (text) => {
    const { saved } = await say(text, chat);
    expect(saved).toEqual([]);
  });

  it("does not read a thousand thousand as two thousand", async () => {
    const { saved } = await say("spent a thousand thousand on rent", chat);
    expect(saved).toEqual([]);
  });

  it("converts one thousand, two hundred whole or not at all", () => {
    for (const text of ["spent one thousand, two hundred on rent", "rent one thousand, two hundred cedis"]) {
      expect(withNumeralAmounts(text)).toMatch(/1200|^[^\d]*$/);
    }
  });

  it.each([
    ["got paid two thousand", "got paid 2000"],
    ["budget of five hundred for food", "budget of 500 for food"],
    ["saved two hundred", "saved 200"],
    ["spent twenty on lunch", "spent 20 on lunch"],
  ])("still reads %s", (text, read) => {
    expect(withNumeralAmounts(text)).toBe(read);
  });

  it.each(["call me on 0244123456", "pay day is the 1st", "my 2 kids", "I owe Kofi fifty", "spent two hours at the gym", "paid two to five people"])("leaves %s as typed", (text) => {
    expect(withNumeralAmounts(text)).toBe(text);
  });

  it.each(["what did I spend in the last two weeks", "what is my budget", "how much have I spent on food"])("keeps the usual reply to a question the model can't read: %s", async (text) => {
    const { result } = await say(text);
    expect(result.text).not.toMatch(/couldn't read the amount/i);
  });
});
