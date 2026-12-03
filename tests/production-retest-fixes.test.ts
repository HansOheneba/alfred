import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { chatChoiceSchema } from "@/lib/accounts/chat-request";
import { chatChoices } from "@/lib/accounts/chat-choices";
import { interpretMessage, type InterpretRequest } from "@/lib/ai/model";
import { claimsSaved, talksOfSaving } from "@/lib/ai/voice";
import { brief, signed } from "@/app/components/money-format";
import { announceLedgerChange, LEDGER_CHANGED_EVENT, onLedgerChange } from "@/app/components/ledger-events";
import { converse, onlyTrueSaves, UNCONFIRMED_SAVE } from "@/lib/conversation/turn";
import type { ActionContext } from "@/lib/finance/action-router";
import { budgetCategory } from "@/lib/finance/budget-save";
import { countsAsSpending, normalizeCategory } from "@/lib/finance/categories";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { simpleLog } from "@/lib/finance/simple-log";
import type { FinanceAction, InterpretedAction } from "@/lib/finance/schemas";
import { buildOverviewSummary } from "@/lib/web/overview-summary";
import { handleProfileTurn, openChoices, type StudioDeps } from "@/lib/studio/handle";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { profile } from "./helpers";

// The production retest of 2 Dec 2026 (955bba5): eight fixes, each checked here without a real model.
const NOW = new Date("2026-12-02T16:30:00.000Z");

function setup() {
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  const owner = profile(42, { currency: "GHS" });
  let sequence = 0;
  const ctx = (): ActionContext => ({
    profile: owner, store, now: NOW, updateId: ++sequence, chatId: 0,
    confirmTransactions: "auto", pendingTtlMs: 900_000,
    createId: () => `8f02f5de-1111-4111-8111-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `action${++sequence}`,
    rates: async () => ({ GHS: 1 }),
  });
  const say = async (text: string, interpret: (request: InterpretRequest) => Promise<InterpretedAction> = async () => { throw new Error("The model is not needed here."); }) => {
    const reply = await converse(text, ctx(), { store, messages, interpret, createId: () => `id-${++sequence}` }, { channel: "web" });
    await messages.append({ ownerId: owner.profileId, role: "user", body: text, channel: "web" });
    await messages.append({ ownerId: owner.profileId, role: "assistant", body: reply.text, channel: "web", intent: reply.intent });
    return reply;
  };
  const active = async () => (await store.listTransactions(owner.profileId)).filter((row) => row.status === "active");
  let saved = 0;
  // Every log shows a Save this? card first; a typed yes is what saves it.
  const log = async (text: string, interpret?: (request: InterpretRequest) => Promise<InterpretedAction>) => {
    const card = await say(text, interpret);
    expect(card.kind, text).toBe("confirm");
    expect(await active()).toHaveLength(saved);
    const done = await say("yes");
    saved = (await active()).length;
    return { card, done };
  };
  return { store, owner, say, log, active };
}

const spend = (amount: string, category: string, description: string): InterpretedAction => ({
  type: "create_transaction", explicit: true,
  transactions: [{ transaction_type: "expense", amount, currency: "GHS", category, description, date: null, payment_method: null, notes: null }],
} as InterpretedAction);

describe("1. saved only after the database confirms the write", () => {
  it("each of two similar logs creates its own row, read from the message without the model", async () => {
    const { log, active } = setup();
    const model = vi.fn(async (): Promise<InterpretedAction> => ({ type: "chat", message: "Got your lunch down again, includes this one.", topic: "money" }));
    const two = (await log("spent 11 on lunch QA r12 food two", model)).done;
    const three = (await log("spent 11 on lunch QA r12 food three", model)).done;
    expect(model).not.toHaveBeenCalled();
    expect(two.receipts?.[0]).toMatchObject({ item: "Lunch QA r12 food two", category: "Food" });
    expect(three.receipts?.[0]).toMatchObject({ item: "Lunch QA r12 food three", category: "Food" });
    expect((await active()).map((row) => row.description)).toEqual(["Lunch QA r12 food two", "Lunch QA r12 food three"]);
  });

  it("spent 11 on lunch twice asks about the repeat, and a yes saves the second", async () => {
    const { log, active } = setup();
    await log("spent 11 on lunch");
    const { card, done } = await log("spent 11 on lunch");
    expect(card.text).toContain("You already have this saved");
    expect(done.kind).toBe("text");
    expect(done.receipts).toHaveLength(1);
    expect(await active()).toHaveLength(2);
  });

  it("a write that fails never produces a saved message, and offers to try again", async () => {
    const { store, say, active } = setup();
    store.appendTransaction = vi.fn(async () => { throw new Error("connection reset"); });
    expect((await say("spent 11 on lunch")).kind).toBe("confirm");
    const reply = await say("yes");
    expect(claimsSaved(reply.text)).toBe(false);
    expect(reply.text).toContain("Nothing was saved");
    expect(reply.text).toContain("try once more");
    expect(reply.receipts ?? []).toHaveLength(0);
    expect(await active()).toHaveLength(0);
  });

  it("a write that comes back empty is not a save either", async () => {
    const { store, say } = setup();
    store.appendTransaction = vi.fn(async () => undefined as never);
    expect((await say("spent 11 on lunch")).kind).toBe("confirm");
    const reply = await say("yes");
    expect(claimsSaved(reply.text)).toBe(false);
    expect(reply.text).toContain("Nothing was saved");
  });

  it("a model reply claiming a save with no new row never reaches the person as a save", async () => {
    const { say, active } = setup();
    const reply = await say("how's lunch going", async () => ({ type: "chat", message: "Got your lunch down again, it's all logged.", topic: "money" }));
    expect(claimsSaved(reply.text)).toBe(false);
    expect(await active()).toHaveLength(0);
  });

  it("the last check swaps any saved-type reply without a new row for a plain one, and logs it as an error", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const create = [spend("11.00", "Food", "Lunch") as FinanceAction];
    const checked = onlyTrueSaves({ kind: "text", text: "Got your lunch down again… includes this one." }, create, "42");
    expect(checked.text).toBe(UNCONFIRMED_SAVE);
    expect(errors.mock.calls.some(([line]) => String(line).includes("false_save_claim"))).toBe(true);
    errors.mockRestore();
  });

  it("leaves a true save, a card and a negative alone", () => {
    const chat: FinanceAction[] = [{ type: "chat", message: "", topic: "money" }];
    expect(onlyTrueSaves({ kind: "text", text: "Saved GHS 11.00 for lunch.", receipts: [{ transactionId: "t", item: "Lunch", amount: "11.00", currency: "GHS", category: "Food", date: "2026-12-02" }] }, chat, "42").text).toContain("Saved");
    expect(onlyTrueSaves({ kind: "confirm", text: "Saved? Confirm or cancel.", actionId: "a" }, chat, "42").kind).toBe("confirm");
    expect(onlyTrueSaves({ kind: "text", text: "Nothing was saved. Tell me the amount." }, chat, "42").text).toContain("Nothing was saved");
    expect(onlyTrueSaves({ kind: "text", text: "Food budget set. Filed under Food." }, [{ type: "set_budget", category: "Food", amount: "300.00", currency: "GHS", period: "2026-12" } as FinanceAction], "42").text).toContain("Filed");
  });

  it("hears 'got your lunch down' as a save claim", () => {
    expect(talksOfSaving("Got your lunch down again… includes this one")).toBe(true);
    expect(claimsSaved("I couldn't save that. Nothing was saved.")).toBe(false);
  });
});

describe("2. Savings and Investment are money out, never spending", () => {
  it("takes no budget and isn't spending", () => {
    for (const name of ["Savings", "Investment"]) {
      expect(countsAsSpending(name)).toBe(false);
      expect(budgetCategory(name, []).ok).toBe(false);
    }
  });

  it("stays out of Where it went and out of money out on Home and Activity", () => {
    const row = (id: string, category: string, minor: number) => ({ id, date: "2026-12-02", type: "expense" as const, minor, currency: "GHS", category, description: category, account: null, source: "chat" });
    const summary = buildOverviewSummary({ currency: "GHS", today: "2026-12-02", rows: [row("1", "Food", 1000), row("2", "Savings", 5000), row("3", "Investment", 7000)],
      budgets: [], goals: [], owed: [], owe: [], insights: [], bank: { needsLabel: [], balances: [] } } as never);
    expect(summary.monthCategories["2026-12"].map((item) => item.category)).toEqual(["Food"]);
    expect(summary.monthly.find((item) => item.month === "2026-12")?.spent).toBe(1000);
  });

  it("saving or investing in chat doesn't grow the month's spending line", async () => {
    const { log } = setup();
    await log("spent 11 on lunch");
    const shares = (await log("spent 500 on MTN shares")).done;
    expect(shares.receipts?.[0]).toMatchObject({ category: "Investment" });
    expect(shares.text).not.toContain("spending for the month");
    const lunch = (await log("spent 9 on lunch")).done;
    expect(lunch.text).toContain("Your spending for the month is now GH₵20.00.");
  });
});

describe("3. the sanity check is always the card", () => {
  it("50,000,000 GHS shows the card at once, even when the model asks in words", async () => {
    const { say, active } = setup();
    const reply = await say("spent 50,000,000 on QA r12 sanity", async () => ({ type: "clarify", question: "Did you mean 50,000,000? That's a lot." } as InterpretedAction));
    expect(reply.kind).toBe("confirm");
    expect(reply.text).toContain("far more than you usually record");
    expect(await active()).toHaveLength(0);
  });

  it("a typed yes or confirm saves it", async () => {
    for (const word of ["yes", "confirm"]) {
      const { say, active } = setup();
      await say("spent 60,000,000 on QA r12 sanity", async () => ({ type: "chat", message: "That's a big one!", topic: "money" }));
      const done = await say(word);
      expect(done.receipts, word).toHaveLength(1);
      expect((await active()).map((row) => row.amount)).toEqual(["60000000.00"]);
    }
  });

  it("a typed cancel drops it", async () => {
    const { say, active } = setup();
    await say("spent 50,000,000 on QA r12 sanity", async () => ({ type: "chat", message: "Wow.", topic: "money" }));
    const dropped = await say("cancel");
    expect(dropped.text).toContain("Nothing was changed");
    expect(await active()).toHaveLength(0);
  });
});

describe("4. 'undo' inside a payment's name is part of the name", () => {
  it("spent 18 on QA r12 undo shows the card for 18 and asks to remove nothing", async () => {
    const { log, active } = setup();
    await log("spent 11 on lunch");
    const undoing = vi.fn(async (): Promise<InterpretedAction> => ({ type: "delete_transaction", transaction_id: null, description_query: null, undo_last: true }));
    const { card, done: reply } = await log("spent 18 on QA r12 undo", undoing);
    expect(card.text).toMatch(/^Save this\?\nSpent: GH₵18\.00 · .* · QA r12 undo/);
    expect(reply.kind).toBe("text");
    expect(reply.receipts?.[0]).toMatchObject({ item: "QA r12 undo", amount: "18.00" });
    expect((await active()).map((row) => row.description)).toEqual(["Lunch", "QA r12 undo"]);
  });

  it("undo, undo that and undo the last one still start undo", async () => {
    for (const word of ["undo", "undo that", "undo the last one"]) {
      const { say, log } = setup();
      await log("spent 11 on lunch");
      const reply = await say(word);
      expect(reply.kind, word).toBe("confirm");
      expect(reply.text, word).toMatch(/^Remove Lunch/);
    }
  });
});

describe("5. categories and full names", () => {
  it("files shares under Investment, by rule and from the model's own name for it", async () => {
    expect(simpleLog("spent 500 on MTN shares", "GHS")?.category).toBe("Investment");
    const { log, active } = setup();
    await log("bought some MTN stock today for 500", async () => spend("500.00", "MTN shares", "MTN shares"));
    expect((await active())[0]?.category).toBe("Investment");
  });

  it("asks once about Bolt with quick taps, then reuses the answer", async () => {
    const store = new MemoryFinanceStore();
    let id = 0, cards = 0;
    const deps: StudioDeps = {
      settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
      store, messages: new MemoryMessageLog(), now: () => NOW, interpret: vi.fn(async () => { throw new Error("no model"); }),
      createId: () => `7a1b2c3d-9191-4191-8191-${String(++id).padStart(12, "0")}`,
      createActionId: () => `boltCard${++cards}`,
    };
    const client = (n: number) => `6f0a3c2e-6161-4161-8161-${String(n).padStart(12, "0")}`;
    const asked = await handleProfileTurn(profile(42), { text: "spent 20 on bolt", clientId: client(1) }, deps);
    // A card whose Confirm saves under Transport, with one more tap for any other category.
    expect(asked.text).toBe("Bolt → Transport?");
    expect(asked.actionId).toBe("boltCard1");
    expect(asked.choices?.flat().map((choice) => choice.label)).toEqual(["Another category"]);
    expect(await store.listTransactions("42")).toHaveLength(0);
    // After a reload the chat ends on that question, so the tap comes back while the card is open.
    const history = await deps.messages!.listRecent("42", 10);
    expect((await openChoices(profile(42), deps, history.at(-1))).flat().map((choice) => choice.label)).toEqual(["Another category"]);
    expect(await store.listCategories?.("42")).toEqual([]);

    // "Another category" lists their spending categories; picking Food saves it there.
    const another = asked.choices!.flat().find((choice) => choice.label === "Another category")!.choice!;
    expect(chatChoiceSchema.safeParse({ choice: another, clientId: client(2) }).success).toBe(true);
    const list = await handleProfileTurn(profile(42), { choice: another, clientId: client(2) }, deps);
    expect(list.text).toBe("Which category does Bolt go under?");
    const labels = list.choices!.flat().map((choice) => choice.label);
    expect(labels).toContain("Food");
    expect(labels).not.toContain("Savings");
    const food = list.choices!.flat().find((choice) => choice.label === "Food")!.choice!;
    expect(chatChoiceSchema.safeParse({ choice: food, clientId: client(3) }).success).toBe(true);
    await handleProfileTurn(profile(42), { choice: food, clientId: client(3) }, deps);
    expect((await store.listTransactions("42")).map((row) => [row.description, row.category])).toEqual([["Bolt", "Food"]]);

    // Asked once: the next Bolt's card is already under Food, with no question.
    const next = await handleProfileTurn(profile(42), { text: "spent 15 on bolt", clientId: client(4) }, deps);
    expect(next.choices ?? []).toEqual([]);
    expect(next.text).toMatch(/^Save this\?\nSpent: GH₵15\.00 · Food · Bolt/);
    await handleProfileTurn(profile(42), { decision: "confirm", actionId: next.actionId!, clientId: client(5) }, deps);
    expect((await store.listTransactions("42")).map((row) => row.category)).toEqual(["Food", "Food"]);
    expect(await store.listCategories?.("42")).toEqual([]);
  });

  it("a typed yes to Bolt → Transport? saves it under Transport", async () => {
    const { say, active } = setup();
    const asked = await say("spent 20 on bolt");
    expect(asked.text).toBe("Bolt → Transport?");
    expect(asked.kind).toBe("confirm");
    expect(chatChoices(asked.buttons).flat().map((choice) => choice.label)).toEqual(["Another category"]);
    await say("yes");
    expect((await active()).map((row) => row.category)).toEqual(["Transport"]);
  });

  it("never makes a merchant a category, even when the model names one", async () => {
    const { store, say } = setup();
    await say("bolt ride to work 25", async () => spend("25.00", "Bolt", "Bolt ride"));
    expect(await store.listCategories?.("42")).toEqual([]);
    expect(normalizeCategory("bolt", "expense")).toBeNull();
  });

  it("saves QA r12 maybe sanity under that full name", async () => {
    const { log, active } = setup();
    // Even when the model shortens it, the name they typed is kept.
    await log("spent 30 on QA r12 maybe sanity", async () => spend("30.00", "Misc", "QA maybe sanity"));
    expect((await active())[0]?.description).toBe("QA r12 maybe sanity");
  });
});

describe("6. huge totals read compact on desktop Activity", () => {
  it("writes −GHS 1.1B, not every digit", () => {
    expect(signed("−", brief(105_000_018_600, "GHS"))).toBe("−GHS 1.1B");
    expect(signed("−", brief(4_250, "GHS"))).toBe("−GHS 42.50");
  });
});

describe("7. the chat panel hears about a payment removed in Activity", () => {
  it("passes the change to anything listening, in this tab and others", () => {
    const listeners = new Map<string, Set<(event: Event) => void>>();
    const storage = new Map<string, string>();
    const fake = {
      addEventListener: (type: string, handler: (event: Event) => void) => { (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(handler); },
      removeEventListener: (type: string, handler: (event: Event) => void) => { listeners.get(type)?.delete(handler); },
      dispatchEvent: (event: Event) => { listeners.get(event.type)?.forEach((handler) => handler(event)); return true; },
      localStorage: { setItem: (key: string, value: string) => storage.set(key, value) },
    };
    vi.stubGlobal("window", fake);
    const heard = vi.fn();
    const stop = onLedgerChange(heard);
    announceLedgerChange();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(storage.has(LEDGER_CHANGED_EVENT)).toBe(true);
    // Another tab's change arrives as a storage event.
    fake.dispatchEvent(Object.assign(new Event("storage"), { key: LEDGER_CHANGED_EVENT }));
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    announceLedgerChange();
    expect(heard).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("is announced by Activity's remove", async () => {
    const source = await import("node:fs/promises").then((fs) => fs.readFile("app/activity/activity.tsx", "utf8"));
    expect(source).toMatch(/if \(response\?\.ok && body\?\.ok\) \{ announceLedgerChange\(\); onDeleted\(\); \}/);
    expect(renderToStaticMarkup(createElement("span", null, "ok"))).toBe("<span>ok</span>");
  });
});

describe("8. a transient model failure is retried, never left for the person to resend", () => {
  const settings = { apiKey: "sk-test-key", model: "claude-haiku-5-5", strongModel: "claude-sonnet-5-5" };
  const request = { text: "spent 40 on glovo order", timezone: "Africa/Accra", currency: "GHS", now: NOW, recent: [] };
  const reply = (text: string) => Response.json({ id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
  const failure = (status: number) => Response.json({ type: "error", error: { type: "api_error", message: "Overloaded" } }, { status });

  it("an overload is retried after a pause and answers, with the cause logged", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const fetchImpl = vi.fn().mockResolvedValueOnce(failure(529)).mockResolvedValueOnce(reply(JSON.stringify({ type: "help" })));
    expect((await interpretMessage(settings, request, fetchImpl as typeof fetch)).type).toBe("help");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(info.mock.calls.some(([line]) => /ai_retry.*unavailable.*529/.test(String(line)))).toBe(true);
    info.mockRestore();
  });

  it("gives up after its backoff with the cause logged, never silently", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchImpl = vi.fn(async () => failure(503));
    await expect(interpretMessage(settings, request, fetchImpl as typeof fetch)).rejects.toMatchObject({ code: "unavailable" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(errors.mock.calls.some(([line]) => String(line).includes("ai_gave_up"))).toBe(true);
    errors.mockRestore();
  }, 10_000);

  it("a reply in plain words twice gets one fresh try", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(reply("Sure thing.")).mockResolvedValueOnce(reply("Sure thing."))
      .mockResolvedValueOnce(reply(JSON.stringify({ type: "help" })));
    expect((await interpretMessage(settings, request, fetchImpl as typeof fetch)).type).toBe("help");
  });

  it("a plainly said spend still gets its card by rule when the model stays down", async () => {
    const { say, log, active } = setup();
    const { AiError } = await import("@/lib/errors");
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { done: reply } = await log("spent 18 on QA r12 undo", async () => { throw new AiError("unavailable", "Claude failed with status 529."); });
    expect(reply.receipts?.[0]).toMatchObject({ item: "QA r12 undo", amount: "18.00", category: "Misc" });
    expect(errors.mock.calls.some(([line]) => String(line).includes("interpret_outage_ruled"))).toBe(true);
    const big = await say("spent 50,000,000 on QA r12 sanity", async () => { throw new AiError("timeout", "Claude timed out."); });
    expect(big.kind).toBe("confirm");
    expect(await active()).toHaveLength(1);
    errors.mockRestore();
  });

  it("the stock reply after a failure is shown as written, not reworded by the voice", async () => {
    const { say } = setup();
    const { AiError } = await import("@/lib/errors");
    const voice = vi.fn(async () => "I'm sorry, I can't reply to that just now.");
    const store = new MemoryFinanceStore();
    const reply = await converse("hello there friend", { profile: profile(42), store, now: NOW, updateId: 1, chatId: 0, confirmTransactions: "auto", pendingTtlMs: 900_000, createId: () => "x", createActionId: () => "y" },
      { store, interpret: async () => { throw new AiError("invalid", "plain words"); }, voice, createId: () => "z" }, { channel: "web" });
    expect(voice).not.toHaveBeenCalled();
    expect(reply.text).not.toContain("I'm sorry");
    void say;
  });
});
