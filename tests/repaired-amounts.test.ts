import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { AiError } from "@/lib/errors";
import { MemoryLoanStore } from "@/lib/finance/loans";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { repairedAmounts } from "@/lib/finance/repaired-amounts";
import { MemoryLearningLog } from "@/lib/learning/log";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

// "spent 1o on lunch" was saved as 10.00 without a word: a guessed amount must be shown before it's saved.
const NOW = new Date("2026-12-02T14:00:00.000Z");

async function say(text: string, ...more: string[]) {
  const store = new MemoryFinanceStore();
  const owner = profile(42);
  // The model isn't needed for a plain spend; when it is reached here, it can't read the message.
  const interpret = vi.fn(async () => { throw new AiError("invalid", "unreadable"); });
  const deps: StudioDeps = {
    settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
    store, messages: new MemoryMessageLog(), bank: new MemoryBankStore(), loans: new MemoryLoanStore(), learning: new MemoryLearningLog(), interpret, now: () => NOW,
    createId: () => "7a1b2c3d-9999-4999-8999-000000000078", createActionId: () => "repaired-amount-action",
  };
  let result = await handleProfileTurn(owner, { text, clientId: "6f0a3c2e-7777-4777-8777-000000000002" }, deps);
  for (const [index, next] of more.entries()) result = await handleProfileTurn(owner, { text: next, clientId: `6f0a3c2e-7777-4777-8777-00000000001${index}` }, deps);
  const saved = (await store.listTransactions(owner.profileId)).filter((row) => row.status === "active");
  const pending = (await store.listPendingActions(owner.profileId)).filter((row) => row.status === "pending");
  const budgets = (await store.listBudgets(owner.profileId)).map((row) => [row.category, row.amount]);
  return { result, saved, pending, budgets };
}

describe("amounts Alfred had to repair", () => {
  it.each([
    ["spent 1o on lunch", "10.00"],
    ["spent 1O on lunch", "10.00"],
    ["spent l0 on lunch", "10.00"],
    ["spent 2oo on transport", "200.00"],
    ["spent 1,5oo on rent", "1500.00"],
    ["paid 4o for airtime", "40.00"],
    ["lunch 1o", "10.00"],
    ["1o lunch", "10.00"],
    ["spent 1o.5o on lunch", "10.50"],
    ["lunch 1,ooo", "1000.00"],
    ["lunch $1o", "10.00"],
    ["lunch GH₵1o", "10.00"],
    ["lunch 1o cedis", "10.00"],
    ["lunch l0", "10.00"],
    ["lunch I0", "10.00"],
  ])("%s shows the card with %s instead of saving", async (text, amount) => {
    const { saved, pending, result } = await say(text);
    expect(saved).toEqual([]);
    expect(result.text).toMatch(/^Save this\?/);
    expect(result.text).toContain(`${Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
    expect(pending).toHaveLength(1);
  });

  it.each([
    ["spent 10 on lunch", "10.00"],
    ["spent 200 on transport", "200.00"],
    ["paid 40 for airtime", "40.00"],
  ])("a clean amount shows the card and saves as typed on yes: %s", async (text, amount) => {
    const asked = await say(text);
    expect(asked.saved).toEqual([]);
    expect(asked.result.text).toMatch(/^Save this\?/);
    const { saved, pending } = await say(text, "yes");
    expect(saved.map((row) => row.amount)).toEqual([amount]);
    expect(pending).toEqual([]);
  });

  it.each([
    ["spent 20 on gpt-4o", "20.00", "Gpt-4o"],
    ["spent 20 on chatgpt 4o", "20.00", "Chatgpt 4o"],
    ["spent 20 on wd-4o", "20.00", "Wd-4o"],
    ["spent 20 on room 1o1", "20.00", "Room 1o1"],
    ["spent 50 on lunch at 1o am", "50.00", "Lunch at 1o am"],
  ])("only the amount is repaired, so a name with letter-like digits is kept as typed: %s", async (text, amount, name) => {
    const { saved, pending } = await say(text, "yes");
    expect(saved.map((row) => [row.amount, row.description])).toEqual([[amount, name]]);
    expect(pending).toEqual([]);
  });

  it.each(["USD1o", "KES5oo", "ksh5oo", "GHS2oo"])("a currency code joined to the amount is left as typed, never read as cedis: %s", async (amount) => {
    expect(repairedAmounts(`lunch ${amount}`)).toEqual({ text: `lunch ${amount}`, repaired: false });
    const { saved, result } = await say(`lunch ${amount}`);
    expect(saved).toEqual([]);
    expect(result.text ?? "").not.toMatch(/Lunch (USD|KES|ksh|GHS)/);
  });

  it.each([
    ["food budget 5oo", "500.00"],
    ["set my food budget to 2oo", "200.00"],
    ["budget 5oo for food", "500.00"],
  ])("a budget with a repaired amount goes on the card first: %s", async (text, amount) => {
    const asked = await say(text);
    expect(asked.budgets).toEqual([]);
    expect(asked.pending).toHaveLength(1);
    expect(asked.result.text).toContain(`GH₵${Number(amount).toFixed(2)}`);
    expect((await say(text, "yes")).budgets).toEqual([["Food", amount]]);
  });

  it("a clean budget still saves straight away", async () => {
    const { budgets, pending } = await say("food budget 500");
    expect(budgets).toEqual([["Food", "500.00"]]);
    expect(pending).toEqual([]);
  });

  it.each([
    "spent 10 on Galaxy S10 case",
    "spent 10 on lunch at 1pm",
    "lol",
    "Io",
    "bought 2 bottles of 1l water for 10",
  ])("leaves anything that isn't a repaired amount alone: %s", (text) => {
    expect(repairedAmounts(text)).toEqual({ text, repaired: false });
  });
});
