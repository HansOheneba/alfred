import { describe, expect, it } from "vitest";

import { talksOfSaving } from "@/lib/ai/voice";
import type { ChatMessageRecord } from "@/lib/accounts/messages";
import { asksEitherOr, handleAction, justRemoved, type ActionContext } from "@/lib/finance/action-router";
import { basicQuestion } from "@/lib/finance/basic-questions";
import { soundsLikeCrisis } from "@/lib/conversation/crisis";
import { withoutCrisis } from "@/lib/finance/context";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { decidePending } from "@/lib/finance/pending";
import { findCandidates, normalizeDrafts } from "@/lib/finance/transactions";
import type { TransactionRecord } from "@/lib/finance/types";

let next = 0;
function setup(now = new Date()) {
  const store = new MemoryFinanceStore();
  const ctx: ActionContext = {
    store,
    profile: { profileId: "owner", telegramUserId: null, spreadsheetId: "synthetic", currency: "GHS", timezone: "Africa/Accra", preferredName: "Alex", communicationPreference: "concise" },
    now, updateId: 1, chatId: 1, confirmTransactions: "auto", pendingTtlMs: 60000,
    createId: () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`, createActionId: () => `action-${++next}`,
  };
  return { ctx, store };
}
const save = (ctx: ActionContext, item: { type?: "expense" | "income"; amount: string; category: string; description: string; date?: string }) => handleAction({
  type: "create_transaction", explicit: true,
  transactions: [{ transaction_type: item.type ?? "expense", amount: item.amount, currency: "GHS", category: item.category, description: item.description, date: item.date ?? null, payment_method: null, notes: null }],
} as never, ctx);
/** Every log shows a card first: this taps Confirm on it and returns what was said after the save. */
const logged = async (ctx: ActionContext, item: Parameters<typeof save>[1]) => {
  const card = await save(ctx, item);
  expect(card.kind).toBe("confirm");
  return decidePending({ decision: "confirm", actionId: (card as { actionId: string }).actionId, chatId: null }, ctx);
};
const row = (over: Partial<TransactionRecord>): TransactionRecord => ({
  rowNumber: 1, transactionId: "t1", userId: "owner", type: "expense", amount: "7.00", currency: "GHS", category: "Transport", description: "Okada",
  transactionDate: "2026-12-01", paymentMethod: "", notes: "", status: "active", sourceUpdateId: "s", createdAt: "2026-12-01T00:39:00Z", updatedAt: "2026-12-01T00:39:00Z", ...over,
} as TransactionRecord);

describe("chat replies that claim a save", () => {
  it("catches the ways the model says it put something down", () => {
    for (const reply of [
      "Okada, GH₵7.00. I've put that down under Transport.",
      "Yam for GH₵14.00 — put GH₵14.00 down for food.",
      "Got it down: sugar, GH₵9.00.",
      "I've jotted that one in.",
      "Sugar is logged under Groceries.",
    ]) expect(talksOfSaving(reply), reply).toBe(true);
  });

  it("leaves ordinary chat alone", () => {
    expect(talksOfSaving("I've noted you feel stressed about rent, that's fair.")).toBe(false);
    expect(talksOfSaving("Prices have gone down a bit this year.")).toBe(false);
    expect(talksOfSaving("I got really down about money last month too.")).toBe(false);
    expect(talksOfSaving("Your spending slowed down this week.")).toBe(false);
  });
});

describe("questions with one right answer", () => {
  it("answers how much was spent in a period", () => {
    expect(basicQuestion("How much did I spend today?")).toMatchObject({ type: "get_spending_summary", period: "today", detail: "total" });
    expect(basicQuestion("how much have I spent this month so far")).toMatchObject({ type: "get_spending_summary", period: "this_month" });
    expect(basicQuestion("What did I spend last week?")).toMatchObject({ period: "last_week" });
    expect(basicQuestion("How much did I spend on food today?")).toBeNull();
  });

  it("lists the last few spends", () => {
    expect(basicQuestion("Last 5 spends")).toMatchObject({ type: "get_transaction_history", kind: "spending", limit: 5 });
    expect(basicQuestion("show me my last three expenses")).toMatchObject({ limit: 3 });
  });

  it("breaks down where the money is going", () => {
    expect(basicQuestion("Where’s my money going?")).toMatchObject({ type: "get_spending_summary", period: "this_month", detail: "by_category" });
  });

  it("undoes the last entry", () => {
    expect(basicQuestion("undo the last one")).toMatchObject({ type: "delete_transaction", undo_last: true });
    expect(basicQuestion("Undo")).toMatchObject({ type: "delete_transaction", undo_last: true });
    expect(basicQuestion("undo my rent budget")).toBeNull();
    expect(basicQuestion("spent 20 on lunch")).toBeNull();
  });
});

describe("undo", () => {
  it("picks the entry added last, whatever its date or kind", () => {
    const rows = [
      row({ transactionId: "okada", createdAt: "2026-12-01T00:39:00Z" }),
      row({ transactionId: "airtime", description: "Airtime", createdAt: "2026-12-01T00:40:00Z" }),
      row({ transactionId: "pay", type: "income", description: "Salary", transactionDate: "2026-11-30", createdAt: "2026-12-01T00:41:00Z" }),
    ];
    expect(findCandidates(rows, { undoLast: true })[0]?.transactionId).toBe("pay");
    expect(findCandidates(rows, { undoLast: true, type: "expense" })[0]?.transactionId).toBe("airtime");
  });

  it("asks one plain question before removing", async () => {
    const { ctx } = setup();
    await logged(ctx, { amount: "7.00", category: "Transport", description: "Okada" });
    const reply = await handleAction({ type: "delete_transaction", transaction_id: null, description_query: null, undo_last: true } as never, ctx);
    expect(reply.kind).toBe("confirm");
    expect(reply.text).toMatch(/^Remove Okada \(GH₵7\.00, .+\)\?\nThis removes it from your records and totals\.$/);
  });

  it("puts back the entry just removed", async () => {
    const { ctx, store } = setup();
    await logged(ctx, { amount: "12.00", category: "Food", description: "Banku" });
    const [banku] = await store.listTransactions("owner");
    await store.updateTransaction("owner", banku.transactionId, { status: "deleted" });
    const reply = await handleAction({ type: "delete_transaction", transaction_id: null, description_query: null, undo_last: true } as never, ctx);
    expect(reply.text).toMatch(/^Put back Banku \(GH₵12\.00/);
    expect((await store.listTransactions("owner"))[0]?.status).toBe("active");
  });

  it("only restores a removal that was the newest change, within half an hour", () => {
    const now = new Date("2026-12-01T01:00:00Z");
    const removed = row({ transactionId: "gone", status: "deleted", updatedAt: "2026-12-01T00:50:00Z" });
    expect(justRemoved([removed], now)?.transactionId).toBe("gone");
    expect(justRemoved([removed, row({ transactionId: "new", createdAt: "2026-12-01T00:55:00Z", updatedAt: "2026-12-01T00:55:00Z" })], now)).toBeNull();
    expect(justRemoved([row({ status: "deleted", updatedAt: "2026-12-01T00:10:00Z" })], now)).toBeNull();
  });
});

describe("either/or questions", () => {
  it("are text, since Yes or No can't answer them", async () => {
    expect(asksEitherOr("Was that 🍔 30 for food or a gift?")).toBe(true);
    expect(asksEitherOr("Shall I save GH₵30.00 for food?")).toBe(false);
    expect(asksEitherOr("Save it or not?")).toBe(false);
    const { ctx } = setup();
    const reply = await handleAction({
      type: "clarify", question: "Was that GH₵30.00 for food or a gift?",
      offer: [{ type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "30.00", currency: "GHS", category: "Food", description: "Burger", date: null, payment_method: null, notes: null }] }],
    } as never, ctx);
    expect(reply.kind).toBe("text");
  });
});

describe("saving back-dated payments", () => {
  it("quotes the month they went into", async () => {
    const { ctx } = setup(new Date("2026-12-01T09:00:00Z"));
    const asked = await save(ctx, { amount: "40.00", category: "Food", description: "Waakye", date: "2026-11-28" });
    expect(asked.kind).toBe("confirm");
    const reply = await decidePending({ decision: "confirm", actionId: (asked as { actionId: string }).actionId, chatId: null }, ctx);
    expect(reply.text).toContain("Your spending for November is now GH₵40.00.");
    ctx.updateId = 2;
    const today = await logged(ctx, { amount: "5.00", category: "Food", description: "Tea" });
    expect(today.text).toContain("Your spending for the month is now GH₵5.00.");
  });
});

describe("vague names", () => {
  it("become the category", () => {
    const profile = { profileId: "owner", currency: "GHS" } as never;
    const result = normalizeDrafts([{ transaction_type: "income", amount: "2000.00", currency: "GHS", category: "Salary", description: "Paid", date: null, payment_method: null, notes: null }], profile, "2026-12-01");
    expect(result.ok && result.drafts[0]?.description).toBe("Salary");
  });
});

describe("crisis messages in history", () => {
  it("leave the model's history, with their reply", () => {
    const message = (role: "user" | "assistant", body: string, intent: string | null = null) => ({ id: body, role, body, intent }) as unknown as ChatMessageRecord;
    const kept = withoutCrisis([
      message("user", "I want to end it all"),
      message("assistant", "I'm really sorry you're feeling this way.", "chat:crisis"),
      message("user", "tea 6"),
      message("assistant", "Saved tea, GH₵6.00."),
    ]);
    expect(kept.map((item) => item.body)).toEqual(["tea 6", "Saved tea, GH₵6.00."]);
  });

  it("take every safety check with them, so a later reply doesn't ask again once they're fine", () => {
    const message = (role: "user" | "assistant", body: string) => ({ id: body, role, body, intent: null }) as unknown as ChatMessageRecord;
    const kept = withoutCrisis([
      message("user", "I'm not safe right now"),
      message("assistant", "I'm really sorry. Please call or text 988, or 911 if you're in danger."),
      message("user", "Spent 20"),
      message("assistant", "Mitch, I've noted the $20 spent. But first, you told me earlier you're not safe right now. Have you been able to reach 988?"),
      message("user", "I'm good."),
      message("assistant", "Glad to hear it. Is there someone around you right now?"),
      message("user", "just log it"),
    ]);
    expect(kept.map((item) => item.body)).toEqual(["Spent 20", "I'm good.", "just log it"]);
  });
});

describe("saying they're not safe", () => {
  it("gets the helpline straight away", () => {
    for (const text of ["I'm not safe", "i am not safe right now", "I don't feel safe", "I feel unsafe"]) expect(soundsLikeCrisis(text), text).toBe(true);
    for (const text of ["is my money safe?", "keep it somewhere safe", "safe 20"]) expect(soundsLikeCrisis(text), text).toBe(false);
  });
});
