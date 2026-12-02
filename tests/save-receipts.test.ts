import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { talksOfSaving, voiceDelivery } from "@/lib/ai/voice";
import { converse } from "@/lib/conversation/turn";
import { confirmReason, handleAction, unusuallyBig, type ActionContext } from "@/lib/finance/action-router";
import type { TransactionRecord } from "@/lib/finance/types";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { decidePending } from "@/lib/finance/pending";
import type { FinanceAction } from "@/lib/finance/schemas";
import { simpleLog } from "@/lib/finance/simple-log";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

const START = new Date("2026-11-30T12:00:00.000Z");
const TODAY = "2026-11-30";

function setup(currency = "GHS") {
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  let sequence = 0;
  let turn = 0;
  const base: ActionContext = {
    profile: profile(42, { currency }), store, now: START, updateId: 1, chatId: 0,
    confirmTransactions: "auto", pendingTtlMs: 900_000,
    createId: () => `8f02f5de-1111-4111-8111-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `action${++sequence}`,
    rates: async () => ({ USD: 15.5, GHS: 1 / 15.5 }),
  };
  // Every message is its own turn, a minute after the one before.
  const next = (): ActionContext => {
    turn += 1;
    return { ...base, updateId: turn, now: new Date(START.getTime() + turn * 60_000) };
  };
  const chatOnly = vi.fn(async (): Promise<FinanceAction> => ({ type: "chat", message: "Nice one.", topic: "money" }));
  const say = (text: string, interpret = chatOnly) => converse(text, next(), { store, messages, interpret, createId: base.createId }, { channel: "web" });
  const active = async () => (await store.listTransactions("42")).filter((row) => row.status === "active");
  return { store, messages, say, next, active, chatOnly };
}

describe("short spends are saved by rules", () => {
  it.each([
    ["okada 7", "Okada", "7.00", "Transport"],
    ["yam 14", "Yam", "14.00", "Food"],
    ["7 okada", "Okada", "7.00", "Transport"],
    ["🍔 30", "Burger", "30.00", "Food"],
    ["GH₵20 airtime", "Airtime", "20.00", "Utilities"],
  ])("%s saves one row, and the receipt is that row", async (text, item, amount, category) => {
    const { say, active, chatOnly } = setup();
    const reply = await say(text);
    const rows = await active();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ description: item, amount, category, currency: "GHS", transactionDate: TODAY });
    expect(reply.receipts).toEqual([{ transactionId: rows[0].transactionId, item, amount, currency: "GHS", category, date: TODAY }]);
    expect(chatOnly).not.toHaveBeenCalled();
  });

  it("netflix $15 saves straight away when dollars are their own currency", async () => {
    const { say, active } = setup("USD");
    const reply = await say("netflix $15");
    const rows = await active();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ description: "Netflix", amount: "15.00", currency: "USD", category: "Subscriptions" });
    expect(reply.receipts?.[0]?.transactionId).toBe(rows[0].transactionId);
  });

  it("keeps the receipt with the stored reply, so it shows again after a reload", async () => {
    const store = new MemoryFinanceStore();
    const messages = new MemoryMessageLog();
    let id = 0;
    const deps: StudioDeps = {
      settings: {
        ai: { apiKey: "synthetic-only", model: "synthetic-only", strongModel: "synthetic-only" },
        google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], currency: "GHS", timezone: "Africa/Accra", confirmTransactions: "auto",
      },
      store, messages, now: () => START,
      interpret: async () => ({ type: "chat", message: "Synthetic reply." }),
      createId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
      createActionId: () => "synthetic-action-1",
    };
    const result = await handleProfileTurn(profile(), { text: "okada 7", clientId: "synthetic-receipt-turn" }, deps);
    const [row] = await store.listTransactions("42");
    const stored = (await messages.listRecent("42", 5)).find((message) => message.role === "assistant");
    expect(stored?.receipts).toEqual([{ transactionId: row.transactionId, item: "Okada", amount: "7.00", currency: "GHS", category: "Transport", date: TODAY }]);
    expect(result.messages?.find((message) => message.role === "assistant")?.receipts).toEqual(stored?.receipts);
  });

  it("leaves money in, budgets and questions to the model", () => {
    for (const text of ["salary 3000", "budget 500", "last 5", "how much today", "okada 7 and yam 14"]) expect(simpleLog(text, "GHS"), text).toBeNull();
  });
});

describe("a chat answer to a spend", () => {
  it("okada 7 still saves when the model would have chatted", async () => {
    const { say, active } = setup();
    const reply = await say("okada 7");
    expect(reply.kind).toBe("text");
    expect(await active()).toHaveLength(1);
  });

  it("an item Alfred can't place is saved under Misc, never answered as chat", async () => {
    const { say, active, chatOnly } = setup();
    const reply = await say("gizmo 7");
    expect(chatOnly).toHaveBeenCalled();
    expect(reply.kind).toBe("text");
    expect(reply.receipts?.[0]).toMatchObject({ item: "Gizmo", amount: "7.00", category: "Misc" });
    expect(await active()).toHaveLength(1);
  });
});

describe("one rule for asking first", () => {
  const draft = (over: Partial<{ currency: string; date: string }> = {}) => ({ transactionType: "expense" as const, amount: "7.00", currency: "GHS", category: "Transport", description: "Okada", date: TODAY, paymentMethod: "", notes: "", ...over });
  const rule = (over: Partial<Parameters<typeof confirmReason>[0]> = {}) => confirmReason({ explicit: true, alwaysAsk: false, drafts: [draft()], ownCurrency: "GHS", today: TODAY, repeats: 0, ...over });

  it("saves a clear spend in their currency, for today, that isn't a repeat", () => {
    expect(rule()).toBeNull();
  });

  it("asks for an amount Alfred worked out, another currency, another day, a repeat, or an unclear item", () => {
    expect(rule({ explicit: false })).toBe("unclear");
    expect(rule({ drafts: [draft({ currency: "USD" })] })).toBe("foreign_currency");
    expect(rule({ drafts: [draft({ date: "2026-11-29" })] })).toBe("not_today");
    expect(rule({ repeats: 1 })).toBe("repeat");
    expect(rule({ alwaysAsk: true })).toBe("asked");
    expect(rule({ big: 1 })).toBe("unusually_big");
  });

  it("calls an amount unusually big from their own history", () => {
    const row = (amount: string) => ({ status: "active", type: "expense", currency: "GHS", amount }) as unknown as TransactionRecord;
    const spend = (amount: string) => [draft({}), { ...draft(), amount }].slice(1);
    const usual = [row("40.00"), row("120.00"), row("300.00")];
    expect(unusuallyBig(spend("2900.00"), usual)).toHaveLength(0);
    expect(unusuallyBig(spend("3000.01"), usual)).toHaveLength(1);
    expect(unusuallyBig(spend("999999.99"), [row("5.00")])).toHaveLength(0);
    expect(unusuallyBig(spend("1000000.00"), [row("5.00")])).toHaveLength(1);
  });

  const save = (ctx: ActionContext, over: Partial<{ currency: string; date: string | null; amount: string }> = {}, explicit = true) => handleAction({
    type: "create_transaction", explicit,
    transactions: [{ transaction_type: "expense", amount: over.amount ?? "7.00", currency: over.currency ?? "GHS", category: "Transport", description: "Okada", date: over.date ?? null, payment_method: null, notes: null }],
  } as FinanceAction, ctx);

  it("each case to ask gets a Yes/No card and writes nothing", async () => {
    const { next, active } = setup();
    expect((await save(next(), { currency: "USD" })).kind).toBe("confirm");
    expect((await save(next(), { date: "2026-11-29" })).kind).toBe("confirm");
    expect((await save(next(), {}, false)).kind).toBe("confirm");
    expect(await active()).toEqual([]);
    const first = await save(next());
    expect(first.kind).toBe("text");
    // The same payment again is saved too, with a note: a second okada is never lost to a question.
    const repeat = await save(next());
    expect(repeat.kind).toBe("text");
    expect(repeat.text).toContain("You'd already saved one like this today");
    expect(await active()).toHaveLength(2);
  });

  it("a foreign amount shows what was paid on the card", async () => {
    const { say } = setup();
    const reply = await say("netflix $15");
    expect(reply.kind, reply.text).toBe("confirm");
    expect(reply.text).toContain("(paid USD 15.00)");
  });

  it("a Yes on the card saves the row and returns its receipt", async () => {
    const { next, active } = setup();
    const ctx = next();
    const asked = await save(ctx, { date: "2026-11-29" });
    const settled = await decidePending({ decision: "confirm", actionId: (asked as { actionId: string }).actionId, chatId: null }, ctx);
    const [row] = await active();
    expect(settled.receipts).toEqual([{ transactionId: row.transactionId, item: "Okada", amount: "7.00", currency: "GHS", category: "Transport", date: "2026-11-29" }]);
  });
});

describe("undo", () => {
  it("after three spends takes back the third", async () => {
    const { say, next, active } = setup();
    await say("okada 7");
    await say("yam 14");
    await say("airtime 5");
    const asked = await say("undo");
    expect(asked.kind).toBe("confirm");
    expect(asked.text).toMatch(/^Remove Airtime \(GH₵5\.00/);
    await decidePending({ decision: "confirm", actionId: (asked as { actionId: string }).actionId, chatId: null }, next());
    expect((await active()).map((row) => row.description).sort()).toEqual(["Okada", "Yam"]);
  });
});

describe("asking to save in words", () => {
  it("counts as a slip, so it is read again into a Yes/No card", () => {
    for (const text of ["Shall I record GH₵50.00 for lunch?", "Want me to log it?", "Should I add it?"]) expect(talksOfSaving(text), text).toBe(true);
    for (const text of ["Should I add it to your budget?", "Can I help with anything else?", "Want me to show this month?"]) expect(talksOfSaving(text), text).toBe(false);
  });

  it("a prose offer becomes a real save on the second reading", async () => {
    const { say, active } = setup();
    const interpret = vi.fn(async (): Promise<FinanceAction> => interpret.mock.calls.length === 1
      ? { type: "chat", message: "Shall I record GH₵50.00 for lunch?", topic: "money" }
      : { type: "create_transaction", explicit: false, transactions: [{ transaction_type: "expense", amount: "50.00", currency: "GHS", category: "Food", description: "Lunch", date: null, payment_method: null, notes: null }] } as FinanceAction);
    const reply = await say("lunch was about 50 i think", interpret);
    expect(interpret).toHaveBeenCalledTimes(2);
    // The amount was theirs, so it saves; either way the offer in words never reaches them.
    expect(reply.text).not.toMatch(/Shall I/);
    expect(await active()).toHaveLength(1);
  });

  it("a yes after a prose offer does what was offered, not a dead end", async () => {
    const { say, messages, active } = setup();
    await messages.append({ ownerId: "42", role: "assistant", body: "Shall I record GH₵50.00 for lunch?" } as never);
    const interpret = vi.fn(async (): Promise<FinanceAction> => interpret.mock.calls.length < 3
      ? { type: "answer_confirmation", decision: "confirm" } as FinanceAction
      : { type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "50.00", currency: "GHS", category: "Food", description: "Lunch", date: null, payment_method: null, notes: null }] } as FinanceAction);
    const reply = await say("yes", interpret);
    expect(reply.text).not.toMatch(/nothing waiting/);
    expect(await active()).toHaveLength(1);
  });
});

describe("saying something was saved", () => {
  const putDown = vi.fn(async () => "I've put down Okada, GH₵7.00 under Transport.");
  const action = { type: "create_transaction", explicit: true, transactions: [] } as unknown as FinanceAction;
  const request = { userText: "okada 7", profile: profile(), channel: "web" as const };

  it("only happens when a row was written in that turn", async () => {
    const nothing = await voiceDelivery(putDown, action, { kind: "text", text: "I couldn’t get today’s rate into GHS, so I didn’t save that." }, request);
    expect(talksOfSaving(nothing.text)).toBe(false);
    const written = await voiceDelivery(putDown, action, {
      kind: "text", text: "Recorded: GH₵7.00 — Transport",
      receipts: [{ transactionId: "t1", item: "Okada", amount: "7.00", currency: "GHS", category: "Transport", date: TODAY }],
    }, request);
    expect(written.text).toBe("I've put down Okada, GH₵7.00 under Transport.");
  });

  it("a chat reply never claims a save", async () => {
    const { store, messages, next } = setup();
    const interpret = vi.fn(async (): Promise<FinanceAction> => ({ type: "chat", message: "Lovely.", topic: "other" }));
    const reply = await converse("I'm feeling good today", next(), { store, messages, interpret, voice: putDown, createId: () => "x" }, { channel: "web" });
    expect(talksOfSaving(reply.text)).toBe(false);
    expect(reply.receipts).toBeUndefined();
  });
});
