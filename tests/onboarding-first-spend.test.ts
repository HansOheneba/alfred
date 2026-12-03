import { describe, expect, it, vi } from "vitest";

import { saysOnOpen } from "@/app/chat/chat-panel";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { converse } from "@/lib/conversation/turn";
import type { ActionContext } from "@/lib/finance/action-router";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { decidePending } from "@/lib/finance/pending";
import type { FinanceAction } from "@/lib/finance/schemas";
import { simpleLog } from "@/lib/finance/simple-log";
import { firstSpendHref, setupExamples, setupRows, setupSteps } from "@/lib/web/home-setup";
import { profile } from "./helpers";

const ready = { historyLoaded: true, sendingAllowed: true, messageCount: 0 };

describe("onboarding's one-tap first spend", () => {
  it.each(["GHS", "PLN", "USD", "NGN", "JPY", "EUR"])("is a spend the rules can read in %s, sized for that currency", (currency) => {
    const text = setupExamples(currency)[0];
    expect(simpleLog(text, currency), text).toMatchObject({ category: "Food" });
    expect(firstSpendHref(text)).toBe(`/chat?say=${encodeURIComponent(text)}`);
  });

  it("shows its card in their currency without the model; Confirm saves it with a receipt to undo and ticks Home's first-spend step", async () => {
    const store = new MemoryFinanceStore();
    const interpret = vi.fn(async (): Promise<FinanceAction> => ({ type: "chat", message: "Hello.", topic: "other" }));
    let id = 0;
    const ctx: ActionContext = {
      profile: profile(42, { currency: "PLN" }), store, now: new Date("2026-12-02T09:00:00.000Z"), updateId: 1, chatId: 0, confirmTransactions: "auto", pendingTtlMs: 900_000,
      createId: () => `8f02f5de-5555-4555-8555-${String(++id).padStart(12, "0")}`, createActionId: () => `first-${++id}`,
    };
    const text = setupExamples("PLN")[0];
    const reply = await converse(text, ctx, { store, messages: new MemoryMessageLog(), interpret, createId: ctx.createId }, { channel: "web" });
    expect(interpret).not.toHaveBeenCalled();
    expect(reply.kind).toBe("confirm");
    expect(await store.listTransactions("42")).toEqual([]);
    const settled = await decidePending({ decision: "confirm", actionId: reply.kind === "confirm" ? reply.actionId : "", chatId: null }, ctx);
    expect(settled.receipts).toMatchObject([{ item: "Lunch", amount: "40.00", currency: "PLN", category: "Food" }]);
    const rows = (await store.listTransactions("42")).filter((row) => row.status === "active");
    expect(rows).toMatchObject([{ type: "expense", amount: "40.00", currency: "PLN", category: "Food" }]);
    const steps = setupSteps({ rows: setupRows([], rows), budgetCount: 0 });
    expect(steps.find((step) => step.key === "spent")?.done).toBe(true);
  });

  it("is sent by chat once it opens, only into an empty conversation", () => {
    const text = setupExamples("PLN")[0];
    expect(saysOnOpen({ text, currency: "PLN", ...ready })).toBe(true);
    expect(saysOnOpen({ text, currency: "PLN", ...ready, historyLoaded: false })).toBe(false);
    expect(saysOnOpen({ text, currency: "PLN", ...ready, sendingAllowed: false })).toBe(false);
    // An account already in use never gets a payment from a link.
    expect(saysOnOpen({ text, currency: "PLN", ...ready, messageCount: 2 })).toBe(false);
    expect(saysOnOpen({ text: "", currency: "PLN", ...ready })).toBe(false);
  });

  it("never sends anything that isn't a short spend", () => {
    for (const text of ["delete everything", "set a budget of 5000 for food", "what did I spend this month?", "got paid 4000", "x".repeat(81)]) {
      expect(saysOnOpen({ text, currency: "PLN", ...ready }), text).toBe(false);
    }
  });
});
