import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryLoanStore } from "@/lib/finance/loans";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { openConfirmations } from "@/lib/finance/pending";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { MemoryLearningLog } from "@/lib/learning/log";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

// QA r16: "tea twenty" then "bun thirty" straight after. One word amount asked and the other saved.
// The rule: an amount written in words always gets a Confirm / Cancel card, and a newer card closes the older one.
const START = Date.parse("2026-12-02T14:00:00.000Z");
const TEA = "6f0a3c2e-1616-4616-8616-000000000001";
const BUN = "6f0a3c2e-1616-4616-8616-000000000002";

const spend = (description: string, amount: string): InterpretedAction => ({
  type: "create_transaction", explicit: true,
  transactions: [{ transaction_type: "expense", amount, currency: "GHS", category: "Food", description, date: null, payment_method: null, notes: null }],
} as InterpretedAction);

/** The model reads each message the way QA saw it read: one spend, marked as plainly said. */
function readsAs(text: string): InterpretedAction {
  if (/tea/i.test(text)) return spend("Tea", "20.00");
  if (/bun sixteen/i.test(text)) return spend("Bun", "16.00");
  if (/bun/i.test(text)) return spend("Bun", "30.00");
  if (/budget/i.test(text)) return { type: "set_budget", category: "Food", amount: "200.00", period: null } as InterpretedAction;
  return { type: "chat", message: "Okay.", topic: "money" } as InterpretedAction;
}

function setup() {
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  const owner = profile(42);
  let tick = 0, ids = 0;
  const deps: StudioDeps = {
    settings: { ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" },
    store, messages, bank: new MemoryBankStore(), loans: new MemoryLoanStore(), learning: new MemoryLearningLog(),
    interpret: vi.fn(async (request: { text: string }) => readsAs(request.text)),
    // Each turn starts a second after the one before, like messages sent one after another.
    now: () => new Date(START + 1000 * tick++),
    createId: () => `7a1b2c3d-9999-4999-8999-${String(++ids).padStart(12, "0")}`,
    createActionId: () => `card-${++ids}`,
  };
  const say = (text: string, clientId: string) => handleProfileTurn(owner, { text, clientId }, deps);
  const tap = (actionId: string) => handleProfileTurn(owner, { decision: "confirm", actionId, clientId: `confirm-${actionId}` }, deps);
  const saved = async () => (await store.listTransactions(owner.profileId)).filter((row) => row.status === "active").map((row) => [row.description, row.amount]);
  const card = async (actionId: string | undefined) => (await store.listPendingActions(owner.profileId)).find((row) => row.actionId === actionId);
  const reload = async () => openConfirmations(store, owner.profileId, await messages.listRecent(owner.profileId, 80), new Date(START + 60_000));
  return { say, tap, saved, card, reload, store, owner };
}

describe("amounts written in words always get a card", () => {
  it.each([
    "spent twenty on lunch",
    "spent twenty five cedis on lunch",
    "QA r16 tea twenty",
  ])("%s waits for Confirm instead of saving", async (text) => {
    const { say, saved } = setup();
    const result = await say(text, TEA);
    expect(result.actionId).toBeTruthy();
    expect(await saved()).toEqual([]);
  });

  it("asks even when the same number also appears as digits elsewhere in the message", async () => {
    const { say, saved } = setup();
    const result = await say("QA r16 bun sixteen", BUN);
    expect(result.actionId).toBeTruthy();
    expect(await saved()).toEqual([]);
  });

  it("asks before setting a budget written in words", async () => {
    const { say, owner, store } = setup();
    const result = await say("budget of two hundred for food", TEA);
    expect(result.actionId).toBeTruthy();
    expect(await store.listBudgets(owner.profileId)).toEqual([]);
  });

  it("still saves an amount typed in digits straight away", async () => {
    const { say, saved } = setup();
    const result = await say("spent 20 on lunch", TEA);
    expect(result.actionId).toBeFalsy();
    expect(await saved()).toEqual([["Lunch", "20.00"]]);
  });
});

describe("a new log closes the card before it", () => {
  it("tea twenty then bun thirty: two cards, the tea card closed on the server and Not saved after a reload", async () => {
    const { say, saved, card, reload } = setup();
    const tea = await say("QA r16 tea twenty", TEA);
    const bun = await say("QA r16 bun thirty", BUN);
    expect(tea.actionId).toBeTruthy();
    expect(bun.actionId).toBeTruthy();
    expect(bun.actionId).not.toBe(tea.actionId);
    expect(await saved()).toEqual([]);
    expect((await card(tea.actionId))?.status).not.toBe("pending");
    expect((await card(bun.actionId))?.status).toBe("pending");
    const open = await reload();
    expect(open.get(TEA)).toBeNull();
    expect(open.get(BUN)).toBe(bun.actionId);
  });

  it("sent at the same moment, neither saves, and only the newer card stays open", async () => {
    const { say, saved, card, reload } = setup();
    const [tea, bun] = await Promise.all([say("QA r16 tea twenty", TEA), say("QA r16 bun thirty", BUN)]);
    expect(tea.actionId).toBeTruthy();
    expect(bun.actionId).toBeTruthy();
    expect(await saved()).toEqual([]);
    const statuses = [(await card(tea.actionId))?.status, (await card(bun.actionId))?.status];
    expect(statuses.filter((status) => status === "pending")).toHaveLength(1);
    const open = await reload();
    expect([...open.values()].filter(Boolean)).toHaveLength(1);
    expect([...open.values()].filter((value) => value === null)).toHaveLength(1);
  });

  it("a Confirm tap on the replaced card saves nothing", async () => {
    const { say, tap, saved } = setup();
    const tea = await say("QA r16 tea twenty", TEA);
    await say("QA r16 bun thirty", BUN);
    const result = await tap(tea.actionId!);
    expect(result.text).toMatch(/nothing was saved|nothing was changed/i);
    expect(await saved()).toEqual([]);
  });
});
