import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import type { InterpretRequest } from "@/lib/ai/model";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { AiError } from "@/lib/errors";
import { MemoryLoanStore } from "@/lib/finance/loans";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { openConfirmations } from "@/lib/finance/pending";
import { cardAnswers } from "@/lib/finance/said-day";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { MemoryLearningLog } from "@/lib/learning/log";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

// Production QA: "sometimes I get the card, sometimes I don't". Every spend and every income gets a
// Confirm / Cancel card, the same way every time, and nothing is saved until Confirm.
const START = Date.parse("2026-12-03T14:00:00.000Z");
const SORRY = "Sorry, I didn't catch that. Try something like 'lunch 25' or 'received 100'.";

const spend = (description: string, amount: string, category: string): InterpretedAction => ({
  type: "create_transaction", explicit: true,
  transactions: [{ transaction_type: "expense", amount, currency: "GHS", category, description, date: null, payment_method: null, notes: null }],
} as InterpretedAction);

/** The model reads what the rules leave to it the way production QA saw: an amount in words, a name with digits in it. */
async function readsAs(request: InterpretRequest): Promise<InterpretedAction> {
  if (/^tea twenty$/i.test(request.text)) return spend("Tea", "20.00", "Food");
  if (/^QA r16 taxi 18$/i.test(request.text)) return spend("QA r16 taxi", "18.00", "Transport");
  return { type: "chat", message: "Okay.", topic: "money" } as InterpretedAction;
}

function setup(model: (request: InterpretRequest) => Promise<InterpretedAction> = readsAs) {
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  const owner = profile(42);
  let tick = 0, ids = 0, turns = 0;
  const interpret = vi.fn(model);
  const deps: StudioDeps = {
    settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
    store, messages, bank: new MemoryBankStore(), loans: new MemoryLoanStore(), learning: new MemoryLearningLog(),
    interpret,
    now: () => new Date(START + 1000 * tick++),
    createId: () => `7a1b2c3d-9999-4999-8999-${String(++ids).padStart(12, "0")}`,
    createActionId: () => `card-${++ids}`,
  };
  const say = (text: string) => handleProfileTurn(owner, { text, clientId: `turn-${String(++turns).padStart(4, "0")}` }, deps);
  const tap = (actionId: string, decision: "confirm" | "cancel" = "confirm") => handleProfileTurn(owner, { decision, actionId, clientId: `${decision}-${actionId}` }, deps);
  const saved = async () => (await store.listTransactions(owner.profileId)).filter((row) => row.status === "active").map((row) => [row.type, row.description, row.amount, row.category]);
  const reload = async () => openConfirmations(store, owner.profileId, await messages.listRecent(owner.profileId, 80), new Date(START + 60_000));
  return { say, tap, saved, reload, interpret, store, owner, messages };
}

describe("every spend gets a card", () => {
  it.each(["taxi 18", "lunch 1", "spent 20 on lunch", "QA r16 taxi 18", "tea twenty"])("%s shows Confirm / Cancel and saves nothing until Confirm", async (text) => {
    const { say, tap, saved } = setup();
    const card = await say(text);
    expect(card.actionId).toBeTruthy();
    expect(await saved()).toEqual([]);
    await tap(card.actionId!);
    expect(await saved()).toHaveLength(1);
  });

  it("taxi 18 is read without the model, and Cancel saves nothing", async () => {
    const { say, tap, saved, interpret } = setup();
    const card = await say("taxi 18");
    expect(interpret).not.toHaveBeenCalled();
    const cancelled = await tap(card.actionId!, "cancel");
    expect(cancelled.text).toMatch(/nothing was (?:changed|saved)/i);
    expect(await saved()).toEqual([]);
  });

  it("a spend the model reads still gets a card", async () => {
    const { say, saved } = setup(async () => ({ type: "create_transaction", explicit: true,
      transactions: [{ transaction_type: "expense", amount: "45.00", currency: "GHS", category: "Food", description: "Dinner with Ama", date: null, payment_method: null, notes: null }] } as InterpretedAction));
    const card = await say("dinner with Ama was 45");
    expect(card.actionId).toBeTruthy();
    expect(await saved()).toEqual([]);
  });
});

describe("money in asks what it was for", () => {
  it.each(["I received 10", "received 10"])("%s: one question, the answer goes on the card, Confirm saves it", async (text) => {
    const { say, tap, saved, interpret } = setup();
    const asked = await say(text);
    expect(asked.actionId).toBeFalsy();
    expect(asked.text).toMatch(/what was .*for\?$/i);
    const card = await say("gift");
    expect(card.actionId).toBeTruthy();
    expect(card.text).toContain("GH₵10.00");
    expect(await saved()).toEqual([]);
    await tap(card.actionId!);
    expect(await saved()).toEqual([["income", "Gift", "10.00", "Gift"]]);
    expect(interpret).not.toHaveBeenCalled();
  });

  it.each([
    ["salary 3000", "3000.00", "Salary"],
    ["got paid 3000", "3000.00", "Salary"],
    ["received 500 from a client", "500.00", null],
  ])("%s already says what it was for, so it goes straight to the card", async (text, amount, category) => {
    const { say, tap, saved } = setup();
    const card = await say(text);
    expect(card.actionId).toBeTruthy();
    expect(await saved()).toEqual([]);
    await tap(card.actionId!);
    const [row] = await saved();
    expect(row[0]).toBe("income");
    expect(row[2]).toBe(amount);
    if (category) expect(row[3]).toBe(category);
  });
});

describe("changing an amount shows the old and the new", () => {
  it("make that 22: a card with 18 and 22, and the amount changes only on Confirm", async () => {
    const { say, tap, saved } = setup();
    const first = await say("QA r16 taxi 18");
    await tap(first.actionId!);
    const card = await say("make that 22");
    expect(card.actionId).toBeTruthy();
    expect(card.text).toContain("Change QA r16 taxi from GH₵18.00 to GH₵22.00?");
    expect((await saved())[0][2]).toBe("18.00");
    await tap(card.actionId!);
    expect(await saved()).toEqual([["expense", "QA r16 taxi", "22.00", "Transport"]]);
  });
});

describe("a new log while a card is open asks about the open one first", () => {
  async function teaThenBun() {
    const turn = setup();
    const tea = await turn.say("tea twenty");
    const ask = await turn.say("bun 30");
    return { ...turn, tea, ask };
  }

  it("asks Save it or Drop it about the tea card, and nothing is saved yet", async () => {
    const { tea, ask, saved, reload } = await teaThenBun();
    expect(tea.actionId).toBeTruthy();
    expect(ask.actionId).toBeTruthy();
    expect(ask.text).toMatch(/^Before I log Bun GH₵30\.00: the Tea GH₵20\.00 card is still open\. Save it or drop it\?$/);
    expect(cardAnswers(ask.text)).toEqual({ confirm: "Save it", cancel: "Drop it" });
    expect(await saved()).toEqual([]);
    // After a reload only the question has live buttons; the tea card reads as closed.
    const open = await reload();
    expect(open.get("turn-0001")).toBeNull();
    expect(open.get("turn-0002")).toBe(ask.actionId);
  });

  it("Save it saves the tea, then shows the bun card", async () => {
    const { ask, tap, saved, reload } = await teaThenBun();
    const next = await tap(ask.actionId!, "confirm");
    expect(await saved()).toEqual([["expense", "Tea", "20.00", "Food"]]);
    expect(next.actionId).toBeTruthy();
    expect(next.text).toContain("GH₵30.00");
    expect((await reload()).get(`confirm-${ask.actionId}`)).toBe(next.actionId);
    await tap(next.actionId!);
    expect((await saved()).map((row) => row[1])).toEqual(["Tea", "Bun"]);
  });

  it("Drop it leaves the tea unsaved, then shows the bun card", async () => {
    const { ask, tap, saved } = await teaThenBun();
    const next = await tap(ask.actionId!, "cancel");
    expect(await saved()).toEqual([]);
    expect(next.actionId).toBeTruthy();
    expect(next.text).toContain("GH₵30.00");
    await tap(next.actionId!);
    expect(await saved()).toEqual([["expense", "Bun", "30.00", "Misc"]]);
  });

  it("a typed save it answers the question too", async () => {
    const { say, saved } = await teaThenBun();
    const next = await say("save it");
    expect(await saved()).toEqual([["expense", "Tea", "20.00", "Food"]]);
    expect(next.actionId).toBeTruthy();
  });
});

describe("never stuck on an answer the model can't read", () => {
  it("tries once more without the recent conversation, then says sorry with an example, and money in still works", async () => {
    const { say, interpret, saved } = setup(async () => { throw new AiError("invalid", "unreadable"); });
    const reply = await say("hmm what about the thing from before");
    expect(reply.text).toBe(SORRY);
    expect(interpret).toHaveBeenCalledTimes(2);
    expect(interpret.mock.calls[1][0].history).toEqual([]);
    const second = await say("tell me more about it");
    expect(second.text).toBe(SORRY);
    expect(interpret.mock.calls[2][0].history?.length).toBeGreaterThan(0);
    expect(interpret.mock.calls[3]?.[0].history).toEqual([]);
    const asked = await say("received 10");
    expect(asked.text).toMatch(/what was .*for\?$/i);
    expect(await saved()).toEqual([]);
  });

  it("a retry that reads fine is used", async () => {
    let calls = 0;
    const { say } = setup(async () => {
      calls += 1;
      if (calls === 1) throw new AiError("invalid", "unreadable");
      return { type: "chat", message: "Sure thing.", topic: "other" } as InterpretedAction;
    });
    const reply = await say("how are you");
    expect(reply.text).not.toBe(SORRY);
    expect(calls).toBe(2);
  });
});
