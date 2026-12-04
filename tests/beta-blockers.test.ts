import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { converse } from "@/lib/conversation/turn";
import type { ActionContext } from "@/lib/finance/action-router";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { FinanceAction } from "@/lib/finance/schemas";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

const START = new Date("2026-12-01T18:30:00.000Z");

export function setup(currency = "GHS") {
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  let sequence = 0;
  let turn = 0;
  const base: ActionContext = {
    profile: profile(42, { currency }), store, now: START, updateId: 1, chatId: 0,
    confirmTransactions: "auto", pendingTtlMs: 900_000,
    createId: () => `8f02f5de-3333-4333-8333-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `card${++sequence}`,
  };
  const next = (): ActionContext => { turn += 1; return { ...base, updateId: turn, now: new Date(START.getTime() + turn * 60_000) }; };
  const say = async (text: string, interpret: () => Promise<FinanceAction>) => {
    const ctx = next();
    const reply = await converse(text, ctx, { store, messages, interpret: vi.fn(interpret), createId: base.createId }, { channel: "web" });
    const clientId = `6f0a3c2e-7777-4777-8777-${String(ctx.updateId).padStart(12, "0")}`;
    await messages.append({ ownerId: "42", role: "user", body: text, channel: "web", clientId });
    await messages.append({ ownerId: "42", role: "assistant", body: reply.text, channel: "web", clientId, intent: reply.intent });
    return reply;
  };
  const active = async () => (await store.listTransactions("42")).filter((row) => row.status === "active");
  return { store, messages, say, active };
}

const chat = (message: string) => async (): Promise<FinanceAction> => ({ type: "chat", message, topic: "money" });

describe("the big-amount card", () => {
  it("is a real card with buttons even when the model writes the card out as chat", async () => {
    const { say, active } = setup();
    const reply = await say("spent 500000000 on QA hf", chat("That's far more than you usually record. Is the amount right? GH₵500,000,000.00 · Misc · QA hf · 1 Dec 2026. Confirm or cancel."));
    expect(reply.kind, reply.text).toBe("confirm");
    expect(await active()).toEqual([]);
  });

  const INCOME: FinanceAction = { type: "create_transaction", explicit: true, transactions: [{ transaction_type: "income", amount: "500000000.00", currency: "GHS", category: "Other", description: "QA received", date: null, payment_method: null, notes: null }] } as FinanceAction;
  const CARD_AS_QUESTION = "That's far more than you usually record. Is the amount right? GH₵500,000,000.00 · Other · QA received · 1 Dec 2026. Confirm or cancel.";

  it("a card written out as a question with nothing offered is read again into a real card, and says it's money in", async () => {
    const { say, active } = setup();
    let calls = 0;
    const reply = await say("QA received 500000000 today", async () => (++calls === 1 ? { type: "clarify", question: CARD_AS_QUESTION, offer: null } as FinanceAction : INCOME));
    expect(calls).toBe(2);
    expect(reply.kind, reply.text).toBe("confirm");
    expect(reply.text).toContain("Money in: GH₵500,000,000.00");
    expect(await active()).toEqual([]);
  });

  it("never reaches the person as words when the second reading writes it out again", async () => {
    const { say } = setup();
    const reply = await say("QA received 500000000 today", async () => ({ type: "clarify", question: CARD_AS_QUESTION, offer: null } as FinanceAction));
    expect(reply.text).not.toMatch(/confirm or cancel/i);
  });

  it("a typed yes or confirm settles the card without the model, and a big amount can be saved", async () => {
    for (const word of ["yes", "confirm"]) {
      const store = new MemoryFinanceStore();
      let id = 0, cards = 0;
      const interpret = vi.fn(async () => INCOME);
      const deps: StudioDeps = {
        settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
          supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
          authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
        store, messages: new MemoryMessageLog(), now: () => START, interpret,
        createId: () => `7a1b2c3d-6666-4666-8666-${String(++id).padStart(12, "0")}`,
        createActionId: () => `yes-card-${++cards}`,
      };
      const asked = await handleProfileTurn(profile(42), { text: "QA received 500000000 today", clientId: "6f0a3c2e-5555-4555-8555-000000000001" }, deps);
      expect(asked.actionId).toBeTruthy();
      const done = await handleProfileTurn(profile(42), { text: word, clientId: "6f0a3c2e-5555-4555-8555-000000000002" }, deps);
      expect(interpret).toHaveBeenCalledTimes(1);
      expect(done.text).toMatch(/GH₵500,000,000\.00/);
      expect((await store.listTransactions("42")).filter((row) => row.status === "active")).toHaveLength(1);
    }
  });
});

describe("the most one payment can be depends on the currency", () => {
  it("is about the same real ceiling everywhere, and never more than the database holds", async () => {
    const { capMinor, overCap } = await import("@/lib/finance/amount-cap");
    expect(capMinor("USD")).toBe(100_000_000_00);
    expect(capMinor("PLN")).toBe(100_000_000_00);
    expect(capMinor("GHS")).toBe(1_000_000_000_00);
    expect(capMinor("NGN")).toBe(100_000_000_000_00);
    expect(capMinor("XYZ")).toBe(99_999_999_999_999);
    expect(overCap("5000000000.00", "GHS")).toBe(true);
    expect(overCap("900000000.00", "GHS")).toBe(false);
  });

  it("refuses 5 billion cedis in chat by naming the limit, with no card to say yes to", async () => {
    const { say, active, store } = setup();
    const spend = await say("spent 5000000000 on QA hf", chat("Noted."));
    expect(spend.kind).toBe("text");
    expect(spend.text).toBe("That's more than I can save as one payment: the most is GH₵1,000,000,000.00. Nothing was saved. If you meant a smaller amount, send it again.");
    const income: FinanceAction = { type: "create_transaction", explicit: true, transactions: [{ transaction_type: "income", amount: "5000000000.00", currency: "GHS", category: "Other", description: "QA received", date: null, payment_method: null, notes: null }] } as FinanceAction;
    const received = await say("QA got 5000000000 as a gift", async () => income);
    expect(received.kind).toBe("text");
    expect(received.text).toContain("the most is GH₵1,000,000,000.00");
    expect(await active()).toEqual([]);
    expect((await store.listPendingActions("42")).filter((item) => item.status === "pending")).toEqual([]);
  });

  it("refuses an over-limit budget the same way, and still asks about a big one under it", async () => {
    const { handleAction } = await import("@/lib/finance/action-router");
    const store = new MemoryFinanceStore();
    let n = 0;
    const ctx: ActionContext = { profile: profile(42), store, now: START, updateId: 5, chatId: 0, confirmTransactions: "auto", pendingTtlMs: 900_000, createId: () => `8f02f5de-4444-4444-8444-${String(++n).padStart(12, "0")}`, createActionId: () => `b${++n}` };
    const over = await handleAction({ type: "set_budget", category: "Food", amount: "900000000000.00", currency: null, period: null }, ctx);
    expect(over.kind).toBe("text");
    expect(over.text).toBe("That's more than I can set as a budget: the most is GH₵1,000,000,000.00. No budget was set. If you meant a smaller amount, send it again.");
    const big = await handleAction({ type: "set_budget", category: "Food", amount: "900000000.00", currency: null, period: null }, ctx);
    expect(big.kind).toBe("confirm");
    expect(await store.listBudgets("42")).toEqual([]);
  });

  it("names the currency's own limit in the forms' error", async () => {
    const { amountProblem } = await import("@/lib/finance/money");
    expect(amountProblem("5000000000", "GHS")).toBe("That's more than Alfred can save: the most is GHS 1,000,000,000.00.");
    expect(amountProblem("500000000000", "NGN")).toBe("That's more than Alfred can save: the most is NGN 100,000,000,000.00.");
    expect(amountProblem("200000000", "USD")).toBe("That's more than Alfred can save: the most is USD 100,000,000.00.");
    expect(amountProblem("5000000000", "GHS", true)).toBe("That's more than Alfred can set as a budget: the most is GHS 1,000,000,000.00.");
  });
});

describe("the database must hold every amount the app accepts", () => {
  it("passes with the migrations applied and fails when an amount column is still the old width", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const { readdirSync, readFileSync } = await import("node:fs");
    const { AMOUNT_WIDTH_READY_SQL } = await import("@/lib/supabase/finance-capabilities");
    const db = new PGlite();
    await db.exec("create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
    for (const file of readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql") && !/ \d+\.sql$/.test(name)).sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    expect((await db.query<{ ready: boolean }>(AMOUNT_WIDTH_READY_SQL)).rows[0].ready).toBe(true);
    await db.exec("alter table public.budgets alter column amount type numeric(12,2)");
    expect((await db.query<{ ready: boolean }>(AMOUNT_WIDTH_READY_SQL)).rows[0].ready).toBe(false);
    await db.close();
  }, 60_000);

  it("turns a narrow database into a failing health check, and an unreachable one into unknown", async () => {
    const { amountWidth } = await import("@/lib/supabase/finance-capabilities");
    expect(await amountWidth(async () => true)).toBe("ok");
    expect(await amountWidth(async () => false)).toBe("narrow");
    expect(await amountWidth(async () => { throw new Error("no database"); })).toBe("unknown");
  });
});
