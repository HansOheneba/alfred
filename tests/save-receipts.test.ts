import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { talksOfSaving, voiceDelivery } from "@/lib/ai/voice";
import { converse } from "@/lib/conversation/turn";
import { handleAction, unusuallyBig, type ActionContext } from "@/lib/finance/action-router";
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
  // Tapping Confirm on a card, as its own turn.
  const confirm = (card: object) => decidePending({ decision: "confirm", actionId: (card as { actionId: string }).actionId, chatId: null }, next());
  return { store, messages, say, next, active, chatOnly, confirm };
}

describe("short spends are read by rules", () => {
  it.each([
    ["okada 7", "Okada", "7.00", "Transport"],
    ["yam 14", "Yam", "14.00", "Food"],
    ["7 okada", "Okada", "7.00", "Transport"],
    ["🍔 30", "Burger", "30.00", "Food"],
    ["GH₵20 airtime", "Airtime", "20.00", "Utilities"],
  ])("%s shows a card, and Confirm saves one row whose receipt is that row", async (text, item, amount, category) => {
    const { say, active, chatOnly, confirm } = setup();
    const card = await say(text);
    expect(card.kind).toBe("confirm");
    expect(await active()).toEqual([]);
    const reply = await confirm(card);
    const rows = await active();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ description: item, amount, category, currency: "GHS", transactionDate: TODAY });
    expect(reply.receipts).toEqual([{ transactionId: rows[0].transactionId, item, amount, currency: "GHS", category, date: TODAY }]);
    expect(chatOnly).not.toHaveBeenCalled();
  });

  it("netflix $15 is a dollar card, saved on Confirm, when dollars are their own currency", async () => {
    const { say, active, confirm } = setup("USD");
    const card = await say("netflix $15");
    expect(card.kind).toBe("confirm");
    expect(card.text).not.toContain("(paid");
    const reply = await confirm(card);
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
    const card = await handleProfileTurn(profile(), { text: "okada 7", clientId: "synthetic-receipt-turn" }, deps);
    const result = await handleProfileTurn(profile(), { decision: "confirm", actionId: card.actionId!, clientId: "synthetic-receipt-confirm" }, deps);
    const [row] = await store.listTransactions("42");
    // The newest Alfred message is the reply to Confirm, which carries the receipt.
    const stored = (await messages.listRecent("42", 5)).findLast((message) => message.role === "assistant");
    expect(stored?.receipts).toEqual([{ transactionId: row.transactionId, item: "Okada", amount: "7.00", currency: "GHS", category: "Transport", date: TODAY }]);
    expect(result.messages?.find((message) => message.role === "assistant")?.receipts).toEqual(stored?.receipts);
  });

  it("leaves money in, budgets and questions to the model", () => {
    for (const text of ["salary 3000", "budget 500", "last 5", "how much today", "okada 7 and yam 14"]) expect(simpleLog(text, "GHS"), text).toBeNull();
  });
});

describe("a chat answer to a spend", () => {
  it("okada 7 still gets a card when the model would have chatted", async () => {
    const { say, active, confirm } = setup();
    const card = await say("okada 7");
    expect(card.kind).toBe("confirm");
    await confirm(card);
    expect(await active()).toHaveLength(1);
  });

  it("an item Alfred can't place goes on a card under Misc, never answered as chat", async () => {
    const { say, active, chatOnly, confirm } = setup();
    const card = await say("gizmo 7");
    expect(chatOnly).toHaveBeenCalled();
    expect(card.kind).toBe("confirm");
    expect(card.text).toContain("Misc · Gizmo");
    const reply = await confirm(card);
    expect(reply.receipts?.[0]).toMatchObject({ item: "Gizmo", amount: "7.00", category: "Misc" });
    expect(await active()).toHaveLength(1);
  });
});

describe("the log card", () => {
  const draft = (over: Partial<{ currency: string; date: string }> = {}) => ({ transactionType: "expense" as const, amount: "7.00", currency: "GHS", category: "Transport", description: "Okada", date: TODAY, paymentMethod: "", notes: "", ...over });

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

  it.each([
    ["a clear spend in their currency, for today", {}, true],
    ["another currency", { currency: "USD" }, true],
    ["another day", { date: "2026-11-29" }, true],
    ["an amount Alfred worked out", {}, false],
  ] as const)("%s gets a Confirm / Cancel card and writes nothing", async (_, over, explicit) => {
    const { next, active } = setup();
    const card = await save(next(), over, explicit);
    expect(card.kind).toBe("confirm");
    expect(card.text).toMatch(/^Save this\?\nSpent: /);
    expect(card.text).not.toContain("Confirm or cancel");
    expect(await active()).toEqual([]);
  });

  it("the same payment again says it's already saved, and Confirm saves the second one too", async () => {
    const { next, active, confirm } = setup();
    await confirm(await save(next()));
    const repeat = await save(next());
    expect(repeat.kind).toBe("confirm");
    expect(repeat.text).toMatch(/^You already have this saved:/);
    // A second okada is never lost to the question: Confirm saves it.
    await confirm(repeat);
    expect(await active()).toHaveLength(2);
  });

  it("a far bigger amount than usual says so on the card", async () => {
    const { next, confirm } = setup();
    for (const amount of ["40.00", "120.00", "300.00"]) await confirm(await save(next(), { amount }));
    const big = await save(next(), { amount: "5000.00" });
    expect(big.kind).toBe("confirm");
    expect(big.text).toMatch(/^That's far more than you usually record\. Is the amount right\?/);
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
    const { say, next, active, confirm } = setup();
    await confirm(await say("okada 7"));
    await confirm(await say("yam 14"));
    await confirm(await say("airtime 5"));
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

  it("a prose offer becomes a real card on the second reading", async () => {
    const { say, active, confirm } = setup();
    const interpret = vi.fn(async (): Promise<FinanceAction> => interpret.mock.calls.length === 1
      ? { type: "chat", message: "Shall I record GH₵50.00 for lunch?", topic: "money" }
      : { type: "create_transaction", explicit: false, transactions: [{ transaction_type: "expense", amount: "50.00", currency: "GHS", category: "Food", description: "Lunch", date: null, payment_method: null, notes: null }] } as FinanceAction);
    const reply = await say("lunch was about 50 i think", interpret);
    expect(interpret).toHaveBeenCalledTimes(2);
    // The offer in words never reaches them: it's a real card, and Confirm saves it.
    expect(reply.text).not.toMatch(/Shall I/);
    expect(reply.kind).toBe("confirm");
    expect(await active()).toEqual([]);
    await confirm(reply);
    expect(await active()).toHaveLength(1);
  });

  it("a yes after a prose offer does what was offered, not a dead end", async () => {
    const { say, messages, active, confirm } = setup();
    await messages.append({ ownerId: "42", role: "assistant", body: "Shall I record GH₵50.00 for lunch?" } as never);
    const interpret = vi.fn(async (): Promise<FinanceAction> => interpret.mock.calls.length < 3
      ? { type: "answer_confirmation", decision: "confirm" } as FinanceAction
      : { type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "50.00", currency: "GHS", category: "Food", description: "Lunch", date: null, payment_method: null, notes: null }] } as FinanceAction);
    const reply = await say("yes", interpret);
    expect(reply.text).not.toMatch(/nothing waiting/);
    expect(reply.kind).toBe("confirm");
    await confirm(reply);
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
