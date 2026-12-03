import { describe, expect, it, vi } from "vitest";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { typedDecision } from "@/lib/finance/pending";
import { cardAnswers } from "@/lib/finance/said-day";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { simpleLog } from "@/lib/finance/simple-log";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { harness, profile, runUpdate, textUpdate } from "./helpers";

// Thursday 3 Dec 2026, mid-afternoon in Accra.
const NOW = new Date("2026-12-03T15:00:00.000Z");
const CHAT: InterpretedAction = { type: "chat", message: "Okay." } as InterpretedAction;

function setup(interpreted: InterpretedAction = CHAT) {
  const store = new MemoryFinanceStore();
  let id = 0, cards = 0, turn = 0;
  const interpret = vi.fn(async () => interpreted);
  const deps: StudioDeps = {
    settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
    store, messages: new MemoryMessageLog(), now: () => NOW, interpret,
    createId: () => `7a1b2c3d-9191-4191-8191-${String(++id).padStart(12, "0")}`,
    createActionId: () => `said-day-card-${++cards}`,
  };
  const clientId = () => `6f0a3c2e-6161-4161-8161-${String(++turn).padStart(12, "0")}`;
  const say = (text: string) => handleProfileTurn(profile(42), { text, clientId: clientId() }, deps);
  const decide = (decision: "confirm" | "cancel", actionId: string) => handleProfileTurn(profile(42), { decision, actionId, clientId: clientId() }, deps);
  const saved = async () => (await store.listTransactions("42")).filter((item) => item.status === "active").map((item) => ({ amount: item.amount, name: item.description, date: item.transactionDate }));
  return { say, decide, saved, interpret };
}

/** Sends a spend and says yes to the card a day other than today shows. */
async function logged(text: string) {
  const chat = setup();
  const asked = await chat.say(text);
  if (asked.actionId) await chat.decide("confirm", asked.actionId);
  return chat.saved();
}

describe("a spend with the day it happened after its name", () => {
  it("reads the name without the day", () => {
    expect(simpleLog("spent 26 on QA r16 snack on Monday", "GHS")?.item).toBe("QA r16 snack");
    expect(simpleLog("spent 26 on QA r16 snack yesterday", "GHS")?.item).toBe("QA r16 snack");
    expect(simpleLog("26 lunch on Tuesday", "GHS")?.item).toBe("Lunch");
  });

  it("saves \"on Monday\" sent on a Thursday on that Monday, named without it", async () => {
    expect(await logged("spent 26 on QA r16 snack on Monday")).toEqual([{ amount: "26.00", name: "QA r16 snack", date: "2026-11-30" }]);
  });

  it("saves yesterday, on Tuesday, on 1 Dec and on 1 December on those days", async () => {
    expect(await logged("spent 26 on QA r16 snack yesterday")).toEqual([{ amount: "26.00", name: "QA r16 snack", date: "2026-12-02" }]);
    expect(await logged("spent 26 on QA r16 snack on Tuesday")).toEqual([{ amount: "26.00", name: "QA r16 snack", date: "2026-12-01" }]);
    expect(await logged("spent 26 on QA r16 snack on 1 Dec")).toEqual([{ amount: "26.00", name: "QA r16 snack", date: "2026-12-01" }]);
    expect(await logged("spent 26 on QA r16 snack on 1 December")).toEqual([{ amount: "26.00", name: "QA r16 snack", date: "2026-12-01" }]);
  });

  it("takes the day out of a name the model sends, and dates it by that day", async () => {
    const chat = setup({ type: "create_transaction", explicit: true, transactions: [{ transaction_type: "expense", amount: "26.00", currency: "GHS", category: "Food", description: "Snack on Monday", date: null, payment_method: null, notes: null }] } as InterpretedAction);
    const asked = await chat.say("grabbed a snack with the team for 26 cedis on Monday, it was nice");
    if (asked.actionId) await chat.decide("confirm", asked.actionId);
    expect(await chat.saved()).toEqual([{ amount: "26.00", name: "Snack", date: "2026-11-30" }]);
  });
});

describe("a day that hasn't come yet this year", () => {
  it("saves nothing and asks whether it was last year", async () => {
    const chat = setup();
    const asked = await chat.say("spent 26 on QA r16 snack on 5 Dec");
    expect(asked.text).toBe("5 Dec hasn't come yet. Is this from last year?");
    expect(asked.actionId).toBeTruthy();
    expect(await chat.saved()).toEqual([]);
  });

  it("saves it dated last year on Yes, last year", async () => {
    const chat = setup();
    const asked = await chat.say("spent 26 on QA r16 snack on 5 Dec");
    await chat.decide("confirm", asked.actionId!);
    expect(await chat.saved()).toEqual([{ amount: "26.00", name: "QA r16 snack", date: "2025-12-05" }]);
  });

  it("saves nothing on No, it's coming up, and says so", async () => {
    const chat = setup();
    const asked = await chat.say("spent 26 on QA r16 snack on 5 Dec");
    const no = await chat.decide("cancel", asked.actionId!);
    expect(no.text).toBe("Okay, I haven't saved it. Tell me again once you've spent it.");
    expect(no.messages?.find((item) => item.role === "user")?.body).toBe("No, it's coming up");
    expect(await chat.saved()).toEqual([]);
  });

  it("answers with Yes, last year and No, it's coming up, tapped or typed", async () => {
    expect(cardAnswers("5 Dec hasn't come yet. Is this from last year?")).toEqual({ confirm: "Yes, last year", cancel: "No, it's coming up" });
    expect(cardAnswers("Save this?")).toEqual({ confirm: "Confirm", cancel: "Cancel" });
    expect(typedDecision("Yes, last year")).toBe("confirm");
    expect(typedDecision("No, it’s coming up")).toBe("cancel");
    const chat = setup();
    const asked = await chat.say("spent 26 on QA r16 snack on 5 Dec");
    const yes = await chat.say("Yes, last year");
    expect(yes.settledActionId).toBe(asked.actionId);
    expect(await chat.saved()).toEqual([{ amount: "26.00", name: "QA r16 snack", date: "2025-12-05" }]);
  });

  it("shows the same two answers in Telegram", async () => {
    // 11 Oct 2026: 5 Dec is still to come.
    const { deps, store, telegram } = harness();
    await runUpdate(textUpdate(1, 42, "spent 26 on QA r16 snack on 5 Dec"), deps);
    expect(telegram.sent[0]?.text).toBe("5 Dec hasn't come yet. Is this from last year?");
    expect(telegram.sent[0]?.buttons?.map((button) => button.text)).toEqual(["Yes, last year", "No, it's coming up"]);
    expect(await store.listTransactions("42")).toEqual([]);
  });
});
