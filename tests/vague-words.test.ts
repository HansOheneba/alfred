import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryBankStore } from "@/lib/bank/store";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { handleSearchLog } from "@/lib/web/search-log";
import { profile } from "./helpers";

// "bar 30" was filed under Food and "bar 20" got "Nothing was saved": a word with no clear category
// should ask once, like Bolt, and remember the answer.
const NOW = new Date("2026-12-02T16:30:00.000Z");

const item = (amount: string, category: string, description: string, currency = "GHS", date: string | null = null) =>
  ({ transaction_type: "expense", amount, currency, category, description, date, payment_method: null, notes: null });
const spend = (amount: string, category: string, description: string, currency = "GHS", date: string | null = null): InterpretedAction => ({
  type: "create_transaction", explicit: true, transactions: [item(amount, category, description, currency, date)],
} as InterpretedAction);

function setup(model: (text: string) => Promise<InterpretedAction> = async () => { throw new Error("no model"); }) {
  const store = new MemoryFinanceStore();
  let id = 0, cards = 0, sent = 0;
  const deps: StudioDeps = {
    settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
    store, messages: new MemoryMessageLog(), now: () => NOW, interpret: vi.fn(async (request: { text: string }) => model(request.text)) as never,
    createId: () => `7a1b2c3d-9292-4292-8292-${String(++id).padStart(12, "0")}`,
    createActionId: () => `vagueCard${++cards}`,
  };
  const client = () => `6f0a3c2e-6262-4262-8262-${String(++sent).padStart(12, "0")}`;
  const say = (text: string) => handleProfileTurn(profile(42), { text, clientId: client() }, deps);
  const tap = (choice: string) => handleProfileTurn(profile(42), { choice, clientId: client() }, deps);
  // Every log shows a Save this? card; nothing is saved until Confirm.
  const confirm = (reply: { actionId?: string }) => {
    expect(reply.actionId).toBeTruthy();
    return handleProfileTurn(profile(42), { decision: "confirm", actionId: reply.actionId!, clientId: client() }, deps);
  };
  const saved = async () => (await store.listTransactions("42")).filter((row) => row.status === "active").map((row) => [row.description, row.amount, row.category]);
  const pick = async (reply: { choices?: { label: string; choice?: string }[][] }, category: string) => {
    const list = await tap(reply.choices!.flat().find((choice) => choice.label === "Another category")!.choice!);
    return tap(list.choices!.flat().find((choice) => choice.label === category)!.choice!);
  };
  return { say, tap, pick, confirm, saved, store, deps };
}

describe("a vague word as the only clue", () => {
  it.each(["bar", "drinks", "party", "outing", "shop", "stuff"])("%s 20 asks once with quick taps, and is never turned away", async (word) => {
    const { say, saved } = setup();
    const asked = await say(`${word} 20`);
    expect(asked.text).toMatch(new RegExp(`^${word} → .+\\?$`, "i"));
    expect(asked.text).not.toMatch(/Nothing was saved/i);
    expect(asked.choices?.flat().map((choice) => choice.label)).toEqual(["Another category"]);
    expect(await saved()).toEqual([]);
  });

  it("remembers the answer: the second bar's card goes straight to the category picked the first time", async () => {
    const { say, tap, confirm, saved } = setup();
    const asked = await say("bar 20");
    const list = await tap(asked.choices!.flat().find((choice) => choice.label === "Another category")!.choice!);
    await tap(list.choices!.flat().find((choice) => choice.label === "Food")!.choice!);
    expect(await saved()).toEqual([["Bar", "20.00", "Food"]]);
    const next = await say("bar 30");
    expect(next.choices ?? []).toEqual([]);
    expect(next.text).toMatch(/^Save this\?\nSpent: GH₵30\.00 · Food · Bar/);
    expect(await saved()).toEqual([["Bar", "20.00", "Food"]]);
    await confirm(next);
    expect(await saved()).toEqual([["Bar", "20.00", "Food"], ["Bar", "30.00", "Food"]]);
  });

  it("a yes to the suggested category is remembered too", async () => {
    const { say, confirm, saved } = setup();
    await say("bar 20");
    await say("yes");
    await confirm(await say("bar 30"));
    expect((await saved()).map((row) => row[2])).toEqual(["Social", "Social"]);
  });

  it("asks even when the model picks a category for the word on its own", async () => {
    const { say, saved } = setup(async () => spend("30.00", "Food", "Bar"));
    const asked = await say("30 at the bar last night");
    expect(asked.text).toMatch(/^Bar → .+\?$/);
    expect(await saved()).toEqual([]);
  });

  it.each([["lunch 20", "Food"], ["spent 20 on lunch", "Food"]])("a clear word never asks, it only shows the card: %s", async (text, category) => {
    const { say, confirm, saved } = setup();
    const reply = await say(text);
    expect(reply.choices ?? []).toEqual([]);
    expect(reply.text).toMatch(/^Save this\?\n/);
    await confirm(reply);
    expect((await saved()).map((row) => row[2])).toEqual([category]);
  });

  it("a clear word beside a vague one never asks: lunch at the bar", async () => {
    const { say, confirm, saved } = setup(async () => spend("20.00", "Food", "Lunch at the bar"));
    const text = "had lunch at the bar, 20", category = "Food";
    const reply = await say(text);
    expect(reply.choices ?? []).toEqual([]);
    expect(reply.text).toMatch(/^Save this\?\n/);
    await confirm(reply);
    expect((await saved()).map((row) => row[2])).toEqual([category]);
  });
});

describe("a vague word that isn't the only clue never asks", () => {
  it.each(["shopping 50", "spent 50 on shopping"])("their own category of that name wins: %s", async (text) => {
    const { say, confirm, saved, store } = setup(async () => spend("50.00", "Shopping", "Shopping"));
    await store.createCategory!({ categoryId: "own-shopping", userId: "42", name: "Shopping", type: "expense", createdAt: NOW.toISOString() });
    const reply = await say(text);
    expect(reply.choices ?? []).toEqual([]);
    await confirm(reply);
    expect((await saved()).map((row) => row[2])).toEqual(["Shopping"]);
  });

  it("a bar budget and then a bar payment go under the same category", async () => {
    const { say, saved, store } = setup(async (text) => /budget/.test(text)
      ? { type: "set_budget", category: "Bar", amount: "200.00", currency: "GHS", period: "2026-12" } as InterpretedAction
      : spend("20.00", "Bar", "Bar"));
    await say("bar budget 200");
    await say("bar 20");
    await say("yes");
    const budgets = (await store.listBudgets("42")).map((budget) => budget.category);
    expect(budgets).toHaveLength(1);
    expect((await saved()).map((row) => row[2])).toEqual(budgets);
  });

  it("the category they name wins: 20 at the bar, put it under Food", async () => {
    const { say, confirm, saved } = setup(async () => spend("20.00", "Food", "Bar"));
    const reply = await say("20 at the bar, put it under Food");
    expect(reply.text).not.toMatch(/→/);
    await confirm(reply);
    expect((await saved()).map((row) => row[2])).toEqual(["Food"]);
  });

  it("the beer emoji goes under Social as before", async () => {
    const { say, confirm, saved } = setup();
    const reply = await say("🍺 30");
    expect(reply.text).not.toMatch(/→/);
    await confirm(reply);
    expect((await saved()).map((row) => row[2])).toEqual(["Social"]);
  });

  it.each(["bar", "drinks"])("answering a bank payment's question with %s files it under Social", async (word) => {
    const owner = profile(42);
    const bank = new MemoryBankStore(), store = new MemoryFinanceStore(), messages = new MemoryMessageLog();
    let id = 0;
    const deps: StudioDeps = {
      settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
      bank, store, messages, now: () => NOW,
      interpret: vi.fn(async (request: { waiting?: { current: unknown } }) =>
        ({ type: "label_payments", answers: [{ items: [request.waiting!.current], action: "category", category: "Social", description: null }] })) as never,
      createId: () => `7a1b2c3d-4444-4444-8444-${String(++id).padStart(12, "0")}`,
      createActionId: () => `bankCard${id}`,
    };
    const message = (await bank.insertMessage({
      ownerId: owner.profileId, source: "gcb", channel: "mac", externalId: "fictional-1", direction: "out", kind: "payment", amount: "80.00", fee: "0.00",
      currency: "GHS", counterparty: "KOFI SPOT", balance: null, occurredAt: NOW.toISOString(), status: "needs_label", raw: "Fictional card fixture 1", textHash: "card-1",
    }))!;
    await messages.append({ ownerId: owner.profileId, role: "assistant", channel: "web", body: "Fictional payment notice",
      clientId: `payment-notice-${message.id}`, intent: "automation:outgoing-payment", paymentNotice: { bankMessageId: message.id, requiresPurpose: true } });
    await handleProfileTurn(owner, { text: word, clientId: "6f0a3c2e-6262-4262-8262-000000000001" }, deps);
    expect((await bank.getMessage(owner.profileId, message.id))?.status).not.toBe("needs_label");
    expect((await store.listTransactions("42")).map((row) => row.category)).toEqual(["Social"]);
  });

  it.each([
    ["I bought a chocolate bar for 5 at the mall", "Chocolate bar", "Food", "bar 20"],
    ["barber shop 30", "Barber shop", "Personal", "shop 20"],
    ["phone shop 400", "Phone shop", "Personal", "shop 20"],
    ["phone from the shop 900", "Phone from the shop", "Personal", "shop 20"],
  ])("an answer for the word alone doesn't file %s", async (text, description, category, first) => {
    const { say, pick, confirm, saved } = setup(async () => spend(`${text.match(/\d+/)![0]}.00`, category, description));
    await pick(await say(first), "Rent & home");
    await confirm(await say(text));
    const last = (await saved()).at(-1)!;
    expect([last[0], last[2]]).toEqual([description, category]);
  });
});

describe("only their own answer is remembered", () => {
  it("a payment filed from a bank text never answers the question", async () => {
    const { say, store } = setup();
    await store.appendTransaction({ transactionId: "3f2a1c4e-1111-4111-8111-111111111111", createdAt: "2026-11-20T12:00:00.000Z", transactionDate: "2026-11-20",
      userId: "42", type: "expense", amount: "1500.00", currency: "GHS", category: "Rent & home", description: "Shop",
      paymentMethod: "MTN MoMo", notes: "", status: "active", updatedAt: "2026-11-20T12:00:00.000Z", sourceUpdateId: "bank:fictional-1" });
    expect((await say("shop 50")).text).toBe("Shop → Personal?");
  });

  it("a bar saved without the question doesn't stop the question next time", async () => {
    const { say, confirm } = setup(async (text) => /Food/.test(text) ? spend("20.00", "Food", "Bar") : spend("30.00", "Social", "Bar"));
    await confirm(await say("20 at the bar, put it under Food"));
    expect((await say("bar 30")).text).toBe("Bar → Social?");
  });

  it("with two vague payments, it asks about the first and the second still asks next time", async () => {
    const two = { type: "create_transaction", explicit: true, transactions: [item("20.00", "Social", "Bar"), item("30.00", "Personal", "Shop")] } as InterpretedAction;
    const { say } = setup(async (text) => text.includes(" and ") ? two : spend("40.00", "Personal", "Shop"));
    expect((await say("bar 20 and shop 30")).text).toMatch(/^Bar → Social\?/);
    await say("yes");
    expect((await say("shop 40")).text).toBe("Shop → Personal?");
  });
});

describe("the question beside other things", () => {
  it("with a clear payment beside it, the question names the vague one and Another category moves only that one", async () => {
    const two = { type: "create_transaction", explicit: true, transactions: [item("20.00", "Food", "Lunch"), item("30.00", "Social", "Drinks")] } as InterpretedAction;
    const { say, pick, saved } = setup(async () => two);
    const asked = await say("lunch 20 and drinks 30");
    expect(asked.text).toMatch(/^Drinks → Social\?/);
    await pick(asked, "Personal");
    expect(await saved()).toEqual([["Lunch", "20.00", "Food"], ["Drinks", "30.00", "Personal"]]);
  });

  it.each([
    ["back-dated", "bar 20 yesterday", spend("20.00", "Social", "Bar", "GHS", "2026-12-01")],
    ["in another currency", "bar $20", spend("20.00", "Social", "Bar", "USD")],
  ])("a card shown because it's %s still asks, with Another category, and the answer is remembered", async (_, text, model) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ result: "success", rates: { USD: 0.1 } })));
    try {
      const { say, pick, confirm, saved } = setup(async () => model);
      const asked = await say(text);
      expect(asked.text).toMatch(/^Bar → Social\?/);
      await pick(asked, "Food");
      expect((await saved()).map((row) => row[2])).toEqual(["Food"]);
      const next = await say("bar 30");
      expect(next.choices ?? []).toEqual([]);
      await confirm(next);
      expect((await saved()).map((row) => row[2])).toEqual(["Food", "Food"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("Activity search", () => {
  const search = async (kit: ReturnType<typeof setup>, text: string, preview = false) => {
    const owner = { profile: profile(42), store: kit.store };
    const response = preview
      ? await handleSearchLog(owner, { text, preview: true }, NOW)
      : await handleSearchLog(owner, { text, requestId: "6f1c1a52-7d0e-4c55-9d7a-1f6c2f0b9a10" }, NOW, () => "00000000-0000-4000-8000-000000000001");
    return (await response.json()).payment as { category: string } | null;
  };

  it("uses the answer they gave in chat", async () => {
    const kit = setup();
    await kit.pick(await kit.say("bar 20"), "Food");
    expect((await search(kit, "bar 30"))?.category).toBe("Food");
  });

  it.each(["stuff 50", "shop 20", "event 50"])("without an answer, doesn't offer %s as a payment", async (text) => {
    expect(await search(setup(), text, true)).toBeNull();
  });
});
