import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import type { InterpretRequest } from "@/lib/ai/model";
import { openThread } from "@/lib/conversation/thread";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

const NOW = new Date("2026-11-05T00:03:30.000Z");
const QUESTION = "Do you want me to record a GH₵1,500.00 Rent & home expense for this month, Mitch?";
const RENT: InterpretedAction = {
  type: "create_transaction",
  explicit: true,
  transactions: [{ transaction_type: "expense", amount: "1500.00", currency: "GHS", category: "Rent & home", description: "Rent", date: "2026-11-05" }],
};

function setup(reply: (request: InterpretRequest) => InterpretedAction) {
  const owner = profile(42);
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  const interpret = vi.fn(async (request: InterpretRequest) => reply(request));
  let sequence = 0;
  const deps: StudioDeps = {
    settings: {
      ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto",
    },
    store, messages, interpret, now: () => NOW,
    createId: () => `7a1b2c3d-4444-4444-8444-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => "synthetic-action",
  };
  async function alfredAsked(body: string) {
    await messages.append({ ownerId: owner.profileId, role: "user", channel: "web", body: "Take the 1,500 rent from my savings", clientId: "earlier-user" });
    await messages.append({ ownerId: owner.profileId, role: "assistant", channel: "web", body, clientId: "earlier-user", intent: "clarify" });
  }
  return { owner, store, interpret, deps, alfredAsked };
}

describe("a yes to a question Alfred asked in plain words", () => {
  it("carries out what Alfred offered instead of saying nothing is waiting", async () => {
    const state = setup((request) => request.text.startsWith("Yes, go ahead") ? RENT : { type: "answer_confirmation", decision: "confirm" });
    await state.alfredAsked(QUESTION);
    const result = await handleProfileTurn(state.owner, { text: "Yes.", clientId: "mitch-yes" }, state.deps);
    expect(result.text).not.toContain("nothing waiting");
    expect(state.interpret).toHaveBeenCalledTimes(2);
    expect(state.interpret.mock.calls[1][0].text).toContain(QUESTION);
    // What was offered is a spend, so it shows its card; Confirm saves it.
    expect(result.actionId).toBeTruthy();
    await handleProfileTurn(state.owner, { decision: "confirm", actionId: result.actionId!, clientId: "mitch-confirm" }, state.deps);
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ amount: "1500.00", category: "Rent & home" }]);
  });

  it("still says nothing is waiting when Alfred didn't ask anything", async () => {
    const state = setup(() => ({ type: "answer_confirmation", decision: "confirm" }));
    await state.alfredAsked("Done. Rent is recorded.");
    const result = await handleProfileTurn(state.owner, { text: "yes", clientId: "bare-yes" }, state.deps);
    expect(result.text).toContain("nothing waiting");
    expect(state.interpret).toHaveBeenCalledTimes(1);
  });

  it("reads a message with an amount again when it came back as a yes with nothing waiting", async () => {
    const SAVINGS: InterpretedAction = {
      type: "create_transaction",
      explicit: true,
      transactions: [{ transaction_type: "expense", amount: "50.00", currency: "GHS", category: "Savings", description: "Savings", date: "2026-11-05" }],
    };
    const state = setup((request) => request.text.includes("new request in its own right") ? SAVINGS : { type: "answer_confirmation", decision: "confirm" });
    await state.alfredAsked("Updated GH₵20.00 trotro fare (Transport).");
    const result = await handleProfileTurn(state.owner, { text: "savings 50", clientId: "after-edit" }, state.deps);
    expect(result.text).not.toContain("nothing waiting");
    expect(state.interpret).toHaveBeenCalledTimes(2);
    expect(result.actionId).toBeTruthy();
    await handleProfileTurn(state.owner, { decision: "confirm", actionId: result.actionId!, clientId: "savings-confirm" }, state.deps);
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ amount: "50.00", category: "Savings" }]);
  });

  it("lets a typed yes settle the card shown for a question that offered one spend", async () => {
    const OFFER: InterpretedAction = { type: "clarify", question: "Do you want me to log GH₵1,500.00 for rent?", offer: [RENT] } as InterpretedAction;
    const state = setup((request) => request.text.startsWith("Yes") ? { type: "answer_confirmation", decision: "confirm" } : OFFER);
    const card = await handleProfileTurn(state.owner, { text: "I think I should log my rent, it was 1,500, is that right?", clientId: "7a1b2c3d-9999-4999-8999-000000000001" }, state.deps);
    expect(card.actionId).toBeTruthy();
    const yes = await handleProfileTurn(state.owner, { text: "Yes.", clientId: "7a1b2c3d-9999-4999-8999-000000000002" }, state.deps);
    expect(yes.text).not.toContain("nothing waiting");
    expect(await state.store.listTransactions(state.owner.profileId)).toMatchObject([{ amount: "1500.00", category: "Rent & home" }]);
  });

  it("tells the model a plain question has nothing saved behind it", () => {
    const lines = openThread({
      history: [{ ownerId: "o", role: "assistant", channel: "web", body: QUESTION, clientId: "c", createdAt: NOW.toISOString(), intent: "clarify" } as never],
      waiting: null, pending: null, now: NOW,
    });
    expect(lines.join(" ")).toContain("return the action your question described");
  });
});
