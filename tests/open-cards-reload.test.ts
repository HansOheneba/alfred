import { describe, expect, it } from "vitest";
import { clientTurnUpdateId } from "@/lib/accounts/messages";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { openConfirmations } from "@/lib/finance/pending";

const NOW = new Date("2026-11-30T12:00:00Z");
const OWNER = "owner-1";
const RENT = "6f0a3c2e-1111-4111-8111-00000000000a";
const FUEL = "6f0a3c2e-1111-4111-8111-00000000000b";
const LATER = "6f0a3c2e-1111-4111-8111-00000000000c";

async function card(store: MemoryFinanceStore, actionId: string, clientId: string, status: "pending" | "completed" | "cancelled" = "pending", expiresAt = "2026-12-01T12:00:00Z") {
  await store.appendPendingAction({
    actionId, userId: OWNER, chatId: "web", actionType: "create_transactions",
    payloadJson: JSON.stringify({ type: "create_transactions", originUpdateId: String(clientTurnUpdateId(clientId)) }),
    status, expiresAt, createdAt: NOW.toISOString(),
  });
}

describe("unanswered Yes/No cards after a reload", () => {
  it("keeps the newest card's buttons through later messages; a newer card replaces an older one", async () => {
    const store = new MemoryFinanceStore();
    await card(store, "rent-card", RENT);
    await card(store, "fuel-card", FUEL);
    const history = [
      { role: "user" as const, clientId: RENT }, { role: "assistant" as const, clientId: RENT },
      { role: "user" as const, clientId: FUEL }, { role: "assistant" as const, clientId: FUEL },
      { role: "user" as const, clientId: LATER }, { role: "assistant" as const, clientId: LATER },
    ];
    const open = await openConfirmations(store, OWNER, history, NOW);
    expect(open.get(RENT)).toBeNull();
    expect(open.get(FUEL)).toBe("fuel-card");
    expect(open.has(LATER)).toBe(false);
  });

  it("drops cards that were answered", async () => {
    const store = new MemoryFinanceStore();
    await card(store, "rent-card", RENT, "completed");
    await card(store, "fuel-card", FUEL, "cancelled");
    const open = await openConfirmations(store, OWNER, [{ role: "assistant", clientId: RENT }, { role: "assistant", clientId: FUEL }], NOW);
    expect(open.size).toBe(0);
  });
});

describe("a card that ran out", () => {
  it("is marked not saved instead of vanishing", async () => {
    const store = new MemoryFinanceStore();
    await card(store, "fuel-card", FUEL, "pending", "2026-11-30T11:00:00Z");
    const open = await openConfirmations(store, OWNER, [{ role: "assistant", clientId: FUEL }], NOW);
    expect(open.has(FUEL)).toBe(true);
    expect(open.get(FUEL)).toBeNull();
  });

  it("loses its buttons in the thread when a reload says it ran out", async () => {
    const { mergeThread } = await import("@/lib/accounts/thread");
    const shown = { id: "a", role: "assistant" as const, text: "Save fuel 200?", channel: "web" as const, createdAt: NOW.toISOString(), clientId: FUEL, actionId: "fuel-card" };
    const [after] = mergeThread([shown], [{ ...shown, actionId: null, cardExpired: true }]);
    expect(after.actionId).toBeNull();
    expect(after.cardExpired).toBe(true);
  });
});
