import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { normalizeCategory } from "@/lib/finance/categories";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

// "bar 30" was filed under Food and "bar 20" got "Nothing was saved": a word with no clear category
// should ask once, like Bolt, and remember the answer.
const NOW = new Date("2026-12-02T16:30:00.000Z");

const spend = (amount: string, category: string, description: string): InterpretedAction => ({
  type: "create_transaction", explicit: true,
  transactions: [{ transaction_type: "expense", amount, currency: "GHS", category, description, date: null, payment_method: null, notes: null }],
} as InterpretedAction);

function setup(model: () => Promise<InterpretedAction> = async () => { throw new Error("no model"); }) {
  const store = new MemoryFinanceStore();
  let id = 0, cards = 0, sent = 0;
  const deps: StudioDeps = {
    settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
    store, messages: new MemoryMessageLog(), now: () => NOW, interpret: vi.fn(model),
    createId: () => `7a1b2c3d-9292-4292-8292-${String(++id).padStart(12, "0")}`,
    createActionId: () => `vagueCard${++cards}`,
  };
  const client = () => `6f0a3c2e-6262-4262-8262-${String(++sent).padStart(12, "0")}`;
  const say = (text: string) => handleProfileTurn(profile(42), { text, clientId: client() }, deps);
  const tap = (choice: string) => handleProfileTurn(profile(42), { choice, clientId: client() }, deps);
  const saved = async () => (await store.listTransactions("42")).filter((row) => row.status === "active").map((row) => [row.description, row.amount, row.category]);
  return { say, tap, saved };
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

  it("remembers the answer: the second bar goes straight to the category picked the first time", async () => {
    const { say, tap, saved } = setup();
    const asked = await say("bar 20");
    const list = await tap(asked.choices!.flat().find((choice) => choice.label === "Another category")!.choice!);
    await tap(list.choices!.flat().find((choice) => choice.label === "Food")!.choice!);
    expect(await saved()).toEqual([["Bar", "20.00", "Food"]]);
    const next = await say("bar 30");
    expect(next.choices ?? []).toEqual([]);
    expect(await saved()).toEqual([["Bar", "20.00", "Food"], ["Bar", "30.00", "Food"]]);
  });

  it("a yes to the suggested category is remembered too", async () => {
    const { say, saved } = setup();
    await say("bar 20");
    await say("yes");
    await say("bar 30");
    expect((await saved()).map((row) => row[2])).toEqual(["Social", "Social"]);
  });

  it("asks even when the model picks a category for the word on its own", async () => {
    const { say, saved } = setup(async () => spend("30.00", "Food", "Bar"));
    const asked = await say("30 at the bar last night");
    expect(asked.text).toMatch(/^Bar → .+\?$/);
    expect(await saved()).toEqual([]);
  });

  it.each([["lunch 20", "Food"], ["spent 20 on lunch", "Food"]])("a clear word never asks: %s", async (text, category) => {
    const { say, saved } = setup();
    const reply = await say(text);
    expect(reply.choices ?? []).toEqual([]);
    expect((await saved()).map((row) => row[2])).toEqual([category]);
  });

  it("a clear word beside a vague one never asks: lunch at the bar", async () => {
    const { say, saved } = setup(async () => spend("20.00", "Food", "Lunch at the bar"));
    const text = "had lunch at the bar, 20", category = "Food";
    const reply = await say(text);
    expect(reply.choices ?? []).toEqual([]);
    expect((await saved()).map((row) => row[2])).toEqual([category]);
  });

  it("bar is no longer filed under Social by a fixed rule", () => {
    expect(normalizeCategory("bar", "expense")).toBeNull();
  });
});
