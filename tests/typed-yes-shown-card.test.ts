import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog, clientTurnUpdateId } from "@/lib/accounts/messages";
import { converse } from "@/lib/conversation/turn";
import type { ActionContext } from "@/lib/finance/action-router";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { FinanceAction } from "@/lib/finance/schemas";
import { profile } from "./helpers";

const now = new Date("2026-11-30T22:43:00.000Z");
const OLD_CARD_TURN = "6f0a3c2e-1111-4111-8111-0000000000a1";
const UNDO_TURN = "6f0a3c2e-1111-4111-8111-0000000000a2";

function setup() {
  const store = new MemoryFinanceStore();
  let sequence = 0;
  const ctx: ActionContext = {
    profile: profile(), store, now, updateId: 17, chatId: 0,
    confirmTransactions: "auto", pendingTtlMs: 900_000,
    createId: () => `8f02f5de-1111-4111-8111-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => `action${++sequence}`,
  };
  return { store, ctx };
}

describe("a typed yes in web chat", () => {
  it("answers Alfred's last question, never an older card further up", async () => {
    const { store, ctx } = setup();
    const messages = new MemoryMessageLog();
    const ownerId = ctx.profile.profileId;
    // "transport 10" got a card eleven minutes ago and nobody answered it.
    await store.appendPendingAction({
      actionId: "old-transport-card", userId: ownerId, chatId: "0", actionType: "offer", status: "pending",
      createdAt: new Date(now.getTime() - 11 * 60_000).toISOString(), expiresAt: new Date(now.getTime() + 4 * 60_000).toISOString(),
      payloadJson: JSON.stringify({ type: "offer", originUpdateId: String(clientTurnUpdateId(OLD_CARD_TURN)), actions: [] }),
    });
    await messages.append({ ownerId, role: "user", body: "transport 10", channel: "web", clientId: OLD_CARD_TURN });
    await messages.append({ ownerId, role: "assistant", body: "Record GH₵10.00 for transport today under Transport?", channel: "web", clientId: OLD_CARD_TURN, intent: "clarify" });
    await messages.append({ ownerId, role: "user", body: "undo", channel: "web", clientId: UNDO_TURN });
    await messages.append({ ownerId, role: "assistant", body: "Undo the last change? It restores the Bread transaction (GH₵12.00, Food) to your totals.", channel: "web", clientId: UNDO_TURN, intent: "clarify" });
    const interpret = vi.fn(async (): Promise<FinanceAction> => ({ type: "help", response: "Okay." } as FinanceAction));
    await converse("yes", ctx, { store, messages, interpret, createId: ctx.createId }, { channel: "web" });
    expect((await store.getPendingAction("old-transport-card"))?.status).toBe("pending");
    expect(await store.listTransactions(ownerId)).toEqual([]);
  });
});
