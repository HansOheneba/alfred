import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { receiptPhase, undoPaymentSave, UNDO_MS } from "@/app/chat/chat-panel";
import { plainBrief, wholeBrief } from "@/app/components/money-format";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { handleAction, unusuallyBigBudget, type ActionContext } from "@/lib/finance/action-router";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { FinanceAction, InterpretedAction } from "@/lib/finance/schemas";
import type { TransactionRecord } from "@/lib/finance/types";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

const NOW = new Date("2026-12-01T17:45:00.000Z");

function context(store = new MemoryFinanceStore()): ActionContext {
  let sequence = 0;
  return {
    profile: profile(42), store, now: NOW, updateId: 9, chatId: 0, confirmTransactions: "auto", pendingTtlMs: 900_000,
    createId: () => `8f02f5de-2222-4222-8222-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `big-${++sequence}`,
  };
}

const spend = (amount: string, explicit = true): FinanceAction => ({
  type: "create_transaction", explicit,
  transactions: [{ transaction_type: "income", amount, currency: "GHS", category: "Other", description: "QA received", date: null, payment_method: null, notes: null }],
} as FinanceAction);

describe("huge amounts", () => {
  it("name their size on the card, even when the card was coming anyway", async () => {
    const ctx = context();
    const asked = await handleAction(spend("500000000.00", false), ctx);
    expect(asked.kind).toBe("confirm");
    expect(asked.text).toMatch(/^That's far more than you usually record\. Is the amount right\?/);
    expect(await ctx.store.listTransactions("42")).toEqual([]);
  });

  it("a budget far above what they spend asks first, and an ordinary one still saves", async () => {
    const ctx = context();
    const big = await handleAction({ type: "set_budget", category: "Food", amount: "900000000.00", currency: null, period: null }, ctx);
    expect(big.kind).toBe("confirm");
    expect(big.text).toContain("Set the Food budget to GH₵900,000,000.00 for December 2026?");
    expect(await ctx.store.listBudgets("42")).toEqual([]);
    const usual = await handleAction({ type: "set_budget", category: "Food", amount: "500.00", currency: null, period: null }, ctx);
    expect(usual.kind).toBe("text");
    expect(await ctx.store.listBudgets("42")).toHaveLength(1);
  });

  it("judges a budget against their biggest month of spending once there's history", () => {
    const row = (date: string, amount: string) => ({ status: "active", type: "expense", currency: "GHS", amount, transactionDate: date }) as unknown as TransactionRecord;
    const history = [row("2026-10-03", "400.00"), row("2026-10-20", "600.00"), row("2026-11-02", "300.00")];
    expect(unusuallyBigBudget("100000.00", "GHS", history)).toBe(false);
    expect(unusuallyBigBudget("100000.01", "GHS", history)).toBe(true);
  });
});

describe("an older card", () => {
  function studio() {
    const store = new MemoryFinanceStore();
    const messages = new MemoryMessageLog();
    let id = 0, actions = 0;
    const replies: InterpretedAction[] = [];
    const deps: StudioDeps = {
      settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
      store, messages, now: () => NOW, interpret: vi.fn(async () => replies.shift()!),
      createId: () => `7a1b2c3d-5555-4555-8555-${String(++id).padStart(12, "0")}`,
      createActionId: () => `card-${++actions}`,
    };
    return { store, deps, replies, owner: profile(42) };
  }
  const yesterday = (amount: string): InterpretedAction => ({ type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount, currency: "GHS", category: "Food", description: "Lunch", date: "2026-11-30", payment_method: null, notes: null }] } as InterpretedAction);

  it("stays open while the chat goes on, and saves when answered later", async () => {
    const { store, deps, replies, owner } = studio();
    replies.push(yesterday("90.00"), { type: "chat", message: "You've spent nothing yet this month.", topic: "money" } as InterpretedAction);
    const card = await handleProfileTurn(owner, { text: "lunch 90 yesterday", clientId: "6f0a3c2e-4444-4444-8444-000000000011" }, deps);
    expect(card.actionId).toBeTruthy();
    await handleProfileTurn(owner, { text: "what did I spend this month", clientId: "6f0a3c2e-4444-4444-8444-000000000012" }, deps);
    const later = await handleProfileTurn(owner, { decision: "confirm", actionId: card.actionId!, clientId: "6f0a3c2e-4444-4444-8444-000000000013" }, deps);
    expect(later.text).not.toContain("replaced by a newer one");
    expect((await store.listTransactions("42")).map((row) => row.amount)).toEqual(["90.00"]);
  });

  it("can't save once a newer card came after it, even if its buttons come back", async () => {
    const { store, deps, replies, owner } = studio();
    replies.push(yesterday("90.00"), yesterday("80.00"));
    const first = await handleProfileTurn(owner, { text: "lunch 90 yesterday", clientId: "6f0a3c2e-4444-4444-8444-000000000001" }, deps);
    const second = await handleProfileTurn(owner, { text: "lunch 80 yesterday", clientId: "6f0a3c2e-4444-4444-8444-000000000002" }, deps);
    // The newer log asks about the open card first; dropping it moves on to the new log's own card.
    expect(second.text).toMatch(/card is still open\. Save it or drop it\?$/);
    const next = await handleProfileTurn(owner, { decision: "cancel", actionId: second.actionId!, clientId: "6f0a3c2e-4444-4444-8444-000000000003" }, deps);
    const stale = await handleProfileTurn(owner, { decision: "confirm", actionId: first.actionId!, clientId: "6f0a3c2e-4444-4444-8444-000000000004" }, deps);
    expect(stale.text).toBe("That question was replaced by a newer one, so nothing was saved from it.");
    await handleProfileTurn(owner, { decision: "confirm", actionId: next.actionId!, clientId: "6f0a3c2e-4444-4444-8444-000000000005" }, deps);
    expect((await store.listTransactions("42")).map((row) => row.amount)).toEqual(["80.00"]);
  });
});

describe("big figures in tight spots", () => {
  it("shorten from a million and stay exact below it", () => {
    expect(plainBrief(148000)).toBe("1,480.00");
    expect(plainBrief(10_000_830_000)).toBe("100M");
    expect(wholeBrief(2_580_000_000)).toBe("25.8M");
    expect(wholeBrief(980_000)).toBe("9,800");
  });
});

describe("Undo on a saved line", () => {
  it("shows for 8 seconds on a save made in this visit, then settles to Saved", () => {
    expect(UNDO_MS).toBe(8_000);
    expect(receiptPhase({ live: true, ended: false, undone: false })).toBe("counting");
    expect(receiptPhase({ live: true, ended: true, undone: false })).toBe("saved");
    // After a reload the line is from an earlier visit: no Undo, whatever happened to the row since.
    expect(receiptPhase({ live: false, ended: false, undone: false })).toBe("saved");
    expect(receiptPhase({ live: true, ended: false, undone: true })).toBe("undone");
  });

  it("takes back exactly that line's payments, and a row already removed in Activity counts as undone", async () => {
    const request = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(await undoPaymentSave([{ transactionId: "t1", item: "Lunch", amount: "20.00", currency: "GHS", category: "Food", date: "2026-12-01" }], request as unknown as typeof fetch)).toBe(true);
    expect(request).toHaveBeenCalledWith("/api/transactions", expect.objectContaining({ method: "DELETE", body: JSON.stringify({ transactionId: "t1" }) }));
    const gone = vi.fn(async () => new Response("{}", { status: 404 }));
    expect(await undoPaymentSave([{ transactionId: "t1", item: "Lunch", amount: "20.00", currency: "GHS", category: "Food", date: "2026-12-01" }], gone as unknown as typeof fetch)).toBe(true);
    const failed = vi.fn(async () => new Response("{}", { status: 500 }));
    expect(await undoPaymentSave([{ transactionId: "t1", item: "Lunch", amount: "20.00", currency: "GHS", category: "Food", date: "2026-12-01" }], failed as unknown as typeof fetch)).toBe(false);
  });
});
