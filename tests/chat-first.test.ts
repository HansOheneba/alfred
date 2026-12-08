import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { converse } from "@/lib/conversation/turn";
import { executeConfirmed, type ActionContext } from "@/lib/finance/action-router";
import { budgetCommand } from "@/lib/finance/budget-save";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { pendingPayloadSchema, type FinanceAction } from "@/lib/finance/schemas";
import { profile } from "./helpers";

const owner = { profile: profile(42, { currency: "PLN", timezone: "Europe/Warsaw" }), store: new MemoryFinanceStore() };
vi.mock("@/lib/web/api", async (original) => ({ ...(await original<typeof import("@/lib/web/api")>()), requireOwner: async () => owner }));

const budgetsRoute = await import("@/app/api/budgets/route");
const { AddPayment, FillItInMyself, TELL_ALFRED } = await import("@/app/components/add-payment");
const { ChatPanel, undoBudgetSave } = await import("@/app/chat/chat-panel");

const NOW = new Date("2026-12-01T10:00:00.000Z");

/** Fetch that answers from the real /api/budgets route, as the Budgets sheet and chat's Undo call it. */
const routeFetch = (async (_url: string, init: RequestInit) => {
  const request = new Request("http://localhost/api/budgets", init);
  return init.method === "DELETE" ? budgetsRoute.DELETE(request) : budgetsRoute.POST(request);
}) as unknown as typeof fetch;

function chat() {
  owner.store = new MemoryFinanceStore();
  let sequence = 0;
  let turn = 0;
  const ctx = (): ActionContext => ({
    profile: owner.profile, store: owner.store, now: new Date(NOW.getTime() + ++turn * 60_000), updateId: turn, chatId: 0,
    confirmTransactions: "auto", pendingTtlMs: 900_000,
    createId: () => `8f02f5de-1111-4111-8111-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `action${++sequence}`,
    rates: async () => ({ PLN: 1 }),
  });
  const model = vi.fn(async (): Promise<FinanceAction> => ({ type: "chat", message: "Sure.", topic: "money" }));
  const say = (text: string) => converse(text, ctx(), { store: owner.store, messages: new MemoryMessageLog(), interpret: model, createId: () => `id-${++sequence}` }, { channel: "web" });
  const budgets = () => owner.store.listBudgets("42");
  return { say, budgets, model, ctx };
}

describe("logging a payment starts in chat", () => {
  it("the button opens chat with the message box focused, with no chooser in between", () => {
    const markup = renderToStaticMarkup(createElement(AddPayment));
    expect(TELL_ALFRED).toBe("/chat?focus=1&from=home");
    expect(markup).toContain(`href="/chat?focus=1&amp;from=home"`);
    // It is labelled for where it goes, so landing in chat is expected.
    expect(markup).toContain("Tell Alfred");
    expect(markup).not.toContain("Add transaction");
  });

  it("shows Confirm and Cancel only on the newest open card; an older one reads Not saved", () => {
    const card = (id: string, text: string, actionId: string) => ({ id, role: "assistant" as const, text, channel: "web" as const, createdAt: "2026-12-01T09:55:00.000Z", clientId: null, actionId });
    const markup = renderToStaticMarkup(createElement(ChatPanel, { ownerId: "fictional-owner", name: "Sample", currency: "GHS", today: "2026-12-01",
      initialMessages: [card("a", "Shall I record GHS 9,999,999.99?", "old"), card("b", "Shall I record GHS 9,000,000.00?", "new")] }));
    expect(markup.match(/>Confirm<\/button>/g)).toHaveLength(1);
    expect(markup.indexOf(">Confirm</button>")).toBeGreaterThan(markup.indexOf("9,000,000.00"));
    expect(markup).toContain("Not saved");
  });

  it("chat has a quiet Fill it in myself link under the message box only when opened from Activity, and it opens the payment form", () => {
    const plain = renderToStaticMarkup(createElement(ChatPanel, { ownerId: "fictional-owner", name: "Sample", initialMessages: [], currency: "PLN", today: "2026-12-01" }));
    expect(plain).not.toContain("Fill it in myself");
    const panel = renderToStaticMarkup(createElement(ChatPanel, { ownerId: "fictional-owner", name: "Sample", initialMessages: [], currency: "PLN", today: "2026-12-01", fillMyself: true }));
    expect(panel).toMatch(/<\/form><button type="button" class="alfred-production-chat-myself"[^>]*>Fill it in myself<\/button>/);
    const closed = renderToStaticMarkup(createElement(FillItInMyself, { currency: "PLN", today: "2026-12-01", onSaved: () => {} }));
    expect(closed).not.toContain('aria-label="New transaction"');
    const opened = renderToStaticMarkup(createElement(FillItInMyself, { currency: "PLN", today: "2026-12-01", onSaved: () => {}, startOpen: true }));
    expect(opened).toContain('role="dialog" aria-modal="true" aria-label="New transaction"');
    expect(opened).toContain('aria-label="Amount"');
  });
});

describe("setting a budget in chat", () => {
  it("reads budgets by rules, in the current month", () => {
    expect(budgetCommand("Budget 300 for food this month", NOW, "Europe/Warsaw")).toEqual({ category: "food", amount: "300.00", period: "2026-12" });
    expect(budgetCommand("Set transport to 150", NOW, "Europe/Warsaw")).toEqual({ category: "transport", amount: "150.00", period: "2026-12" });
    expect(budgetCommand("food budget 250 next month", NOW, "Europe/Warsaw")).toMatchObject({ category: "food", period: "2027-01" });
    for (const text of ["how is my food budget", "budget 300 for qwzx", "set reminders to 9"]) expect(budgetCommand(text, NOW, "Europe/Warsaw"), text).toBeNull();
  });

  it("creates then updates exactly one budget, in the profile currency, and Undo takes each back", async () => {
    const { say, budgets, model, ctx } = chat();
    const first = await say("Budget 300 for food this month");
    expect(model).not.toHaveBeenCalled();
    expect(await budgets()).toEqual([expect.objectContaining({ category: "Food", amount: "300.00", currency: "PLN", period: "2026-12" })]);
    expect(first.text).toBe("Food budget set to 300 zł for December.");
    expect(first.receipts).toEqual([expect.objectContaining({ item: "Food budget set to 300 zł for December", budget: { period: "2026-12", previous: null } })]);

    // Food already has a budget: Alfred asks before replacing it, and nothing changes until they say yes.
    const asked = await say("Set food to 450");
    expect(asked.text).toContain("You already have a Food budget of 300 zł for December. Change it to 450 zł?");
    expect(await budgets()).toEqual([expect.objectContaining({ category: "Food", amount: "300.00" })]);
    expect(await owner.store.listPendingActions("42")).toHaveLength(1);
    // Confirm on the card.
    const [card] = await owner.store.listPendingActions("42");
    const second = await executeConfirmed(pendingPayloadSchema.parse(JSON.parse(card.payloadJson)), ctx());
    expect(await budgets()).toEqual([expect.objectContaining({ category: "Food", amount: "450.00", currency: "PLN", period: "2026-12" })]);
    expect(second.receipts?.[0].budget).toEqual({ period: "2026-12", previous: "300.00" });

    // Undo on the change puts 300 back; Undo on the first save removes it.
    expect(await undoBudgetSave(second.receipts![0], routeFetch)).toBe(true);
    expect(await budgets()).toEqual([expect.objectContaining({ category: "Food", amount: "300.00" })]);
    expect(await undoBudgetSave(first.receipts![0], routeFetch)).toBe(true);
    expect(await budgets()).toEqual([]);
  });

  it("says so when the budget is already that amount", async () => {
    const { say, budgets } = chat();
    await say("Budget 300 for food this month");
    const again = await say("Set food to 300");
    expect(again.text).toBe("Your Food budget for December is already 300 zł.");
    expect(await budgets()).toEqual([expect.objectContaining({ category: "Food", amount: "300.00" })]);
  });

  it("never budgets money coming in", async () => {
    const { say, budgets } = chat();
    const reply = await say("Budget 3000 for salary");
    expect(reply.text).toContain("Budgets are for spending");
    expect(await budgets()).toEqual([]);
    const sheet = await routeFetch("/api/budgets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ category: "Salary", amount: "3000", period: "2026-12" }) });
    expect(sheet.status).toBe(400);
    expect(await budgets()).toEqual([]);
  });

  it("the Budgets sheet and chat write the same record", async () => {
    const { say, budgets } = chat();
    await say("Budget 300 for food this month");
    const fromChat = await budgets();
    owner.store = new MemoryFinanceStore();
    const sheet = await routeFetch("/api/budgets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ category: "Food", amount: "300", period: "2026-12" }) });
    expect(sheet.status).toBe(200);
    const fromSheet = await owner.store.listBudgets("42");
    const same = (rows: typeof fromChat) => rows.map((row) => ({ userId: row.userId, period: row.period, category: row.category, amount: row.amount, currency: row.currency }));
    expect(same(fromSheet)).toEqual(same(fromChat));
  });
});
