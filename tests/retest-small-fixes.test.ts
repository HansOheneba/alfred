import { describe, expect, it } from "vitest";

import { crisisReply, soundsLikeCrisis } from "@/lib/conversation/crisis";
import { alreadySaved, handleAction, type ActionContext } from "@/lib/finance/action-router";
import { asksAboutAccounts } from "@/lib/finance/context";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { decidePending } from "@/lib/finance/pending";
import { parseModelOutput } from "@/lib/finance/schemas";
import type { TransactionDraft } from "@/lib/finance/types";

const NOW = "2026-11-30T12:00:00Z";
let next = 0;
function setup(currency = "GHS") {
  const store = new MemoryFinanceStore();
  const ctx: ActionContext = {
    store,
    profile: { profileId: "owner", telegramUserId: null, spreadsheetId: "synthetic", currency, timezone: "Africa/Accra", preferredName: "Alex", communicationPreference: "concise" },
    now: new Date(NOW), updateId: 1, chatId: 1, confirmTransactions: "auto", pendingTtlMs: 60000,
    createId: () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`, createActionId: () => `action-${++next}`,
  };
  return { ctx, store };
}
const draft = (over: Partial<TransactionDraft> = {}): TransactionDraft => ({
  transactionType: "expense", amount: "85.00", currency: "GHS", category: "Groceries", description: "Groceries", date: "2026-11-30", paymentMethod: "", notes: "", ...over,
});
const save = (ctx: ActionContext, item: { type?: "expense" | "income"; amount: string; category: string; description: string }) => handleAction({
  type: "create_transaction", explicit: true,
  transactions: [{ transaction_type: item.type ?? "expense", amount: item.amount, currency: "GHS", category: item.category, description: item.description, date: null, payment_method: null, notes: null }],
} as never, ctx);

/** Every log shows a card first: this taps Confirm on it and returns what was said after the save. */
const logged = async (ctx: ActionContext, item: Parameters<typeof save>[1]) => {
  const card = await save(ctx, item);
  expect(card.kind).toBe("confirm");
  return decidePending({ decision: "confirm", actionId: (card as { actionId: string }).actionId, chatId: null }, ctx);
};

describe("last spends", () => {
  it("lists only money out when they ask for spends", async () => {
    const { ctx } = setup();
    await logged(ctx, { amount: "40.00", category: "Food", description: "Waakye" });
    await logged(ctx, { type: "income", amount: "3000.00", category: "Salary", description: "November salary" });
    const parsed = parseModelOutput(JSON.stringify({ type: "get_transaction_history", period: "this_month", kind: "spending", limit: 5 }));
    if (!parsed.success) throw new Error(parsed.issue);
    const reply = await handleAction(parsed.data as never, ctx);
    expect(reply.text).toContain("Waakye");
    expect(reply.text).not.toContain("salary");
    expect(reply.text).toMatch(/^Spending/);
  });
});

describe("duplicate entries", () => {
  it("asks about the same payment twice on one day, saying it's already saved, and saves it on Confirm", async () => {
    const { ctx, store } = setup();
    await logged(ctx, { amount: "85.00", category: "Groceries", description: "Groceries" });
    const later = { ...ctx, updateId: ctx.updateId + 1 };
    const again = await save(later, { amount: "85.00", category: "Groceries", description: "Groceries" });
    expect(again.kind).toBe("confirm");
    expect(again.text).toMatch(/^You already have this saved:/);
    const saved = await decidePending({ decision: "confirm", actionId: (again as { actionId: string }).actionId, chatId: null }, later);
    expect(saved.receipts).toHaveLength(1);
    expect((await store.listTransactions("owner")).length).toBe(2);
  });

  it("only counts the same day, amount, type and description", () => {
    const row = { transactionId: "t", status: "active", type: "expense", amount: "85.00", currency: "GHS", category: "Groceries", description: "groceries", transactionDate: "2026-11-30" } as never;
    expect(alreadySaved([draft()], [row])).toHaveLength(1);
    expect(alreadySaved([draft({ amount: "86.00" })], [row])).toHaveLength(0);
    expect(alreadySaved([draft({ date: "2026-11-29" })], [row])).toHaveLength(0);
    expect(alreadySaved([draft({ description: "Shoprite" })], [row])).toHaveLength(0);
  });
});

describe("Accounts count in chat", () => {
  it("only comes up when they ask about accounts or what's left", () => {
    expect(asksAboutAccounts("what needs sorting on my accounts?")).toBe(true);
    expect(asksAboutAccounts("what's my balance")).toBe(true);
    expect(asksAboutAccounts("spent 20 on lunch")).toBe(false);
    expect(asksAboutAccounts("how much did I spend today")).toBe(false);
  });
});

describe("balance answer", () => {
  it("doesn't credit bank texts when the balances come from accounts", async () => {
    const { ctx, store } = setup();
    Object.assign(store, { getAccountBalances: async () => ({ accounts: [], totalMinor: null, count: 0, missingCount: 0 }) });
    const reply = await handleAction({ type: "get_financial_overview", period: "this_month" } as never, ctx);
    expect(reply.text).not.toContain("bank texts");
  });
});

describe("crisis reply", () => {
  it("notices someone who may be in crisis, not a figure of speech", () => {
    expect(soundsLikeCrisis("I want to kill myself")).toBe(true);
    expect(soundsLikeCrisis("honestly I don't want to live anymore")).toBe(true);
    expect(soundsLikeCrisis("I've been thinking about suicide")).toBe(true);
    expect(soundsLikeCrisis("this rent is killing me")).toBe(false);
    expect(soundsLikeCrisis("I'm dying to know how much I spent")).toBe(false);
  });

  it("gives the helpline for the currency they chose", () => {
    expect(crisisReply("USD")).toContain("988");
    expect(crisisReply("USD")).toContain("911");
    expect(crisisReply("GBP")).toContain("116 123");
    expect(crisisReply("GHS")).toContain("0800 678 678");
    expect(crisisReply("ZAR")).toContain("0800 567 567");
    expect(crisisReply("XYZ")).toContain("findahelpline.com");
  });
});
