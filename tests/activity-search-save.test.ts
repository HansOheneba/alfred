import { beforeEach, describe, expect, it, vi } from "vitest";

import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { handleSearchLog } from "@/lib/web/search-log";
import { profile } from "./helpers";

const owner = { profile: profile(42, { currency: "PLN" }), store: new MemoryFinanceStore() };

vi.mock("@/lib/web/api", async (original) => ({
  ...(await original<typeof import("@/lib/web/api")>()),
  requireOwner: async () => owner,
}));

const { DELETE } = await import("@/app/api/transactions/route");

const NOW = new Date("2026-11-30T12:00:00.000Z");
const ids = () => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; };
const active = async () => (await owner.store.listTransactions("42")).filter((row) => row.status === "active");

describe("logging a payment from Activity search", () => {
  beforeEach(() => { owner.store = new MemoryFinanceStore(); });

  it("previews without saving", async () => {
    const reply = await (await handleSearchLog(owner, { text: "50 on bolt", preview: true }, NOW)).json();
    expect(reply.payment).toMatchObject({ type: "expense", item: "Bolt", amount: "50.00", currency: "PLN", category: "Transport" });
    expect(await active()).toHaveLength(0);
    expect((await (await handleSearchLog(owner, { text: "bolt", preview: true }, NOW)).json()).payment).toBeNull();
  });

  it("saves exactly one row, once per tap, and Undo removes it", async () => {
    const requestId = "6f1c1a52-7d0e-4c55-9d7a-1f6c2f0b9a11";
    const createId = ids();
    const first = await (await handleSearchLog(owner, { text: "50 on bolt", requestId }, NOW, createId)).json();
    // The same tap arriving twice (a retry) still saves once.
    await handleSearchLog(owner, { text: "50 on bolt", requestId }, NOW, createId);

    const rows = await active();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: "expense", amount: "50.00", currency: "PLN", category: "Transport", description: "Bolt", transactionDate: "2026-11-30" });
    expect(first.payment).toEqual({ transactionId: rows[0].transactionId, type: "expense", item: "Bolt", amount: "50.00", currency: "PLN", category: "Transport" });

    const undone = await DELETE(new Request("http://localhost/api/transactions", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ transactionId: first.payment.transactionId }) }));
    expect(undone.status).toBe(200);
    expect(await active()).toHaveLength(0);
  });

  it("saves money in as income", async () => {
    await handleSearchLog(owner, { text: "got paid 3000", requestId: "0b7e9a3c-2f41-4d8e-a6b5-5c9d8e7f6a21" }, NOW, ids());
    expect(await active()).toEqual([expect.objectContaining({ type: "income", amount: "3000.00", category: "Salary" })]);
  });

  it("saves nothing when the text isn't a payment", async () => {
    const reply = await handleSearchLog(owner, { text: "how much on bolt", requestId: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d" }, NOW, ids());
    expect(reply.status).toBe(400);
    expect(await active()).toHaveLength(0);
  });
});
