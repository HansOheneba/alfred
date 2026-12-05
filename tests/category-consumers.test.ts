import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as saveBudget } from "@/app/api/budgets/route";
import { PATCH as editTransaction, POST as addTransaction } from "@/app/api/transactions/route";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { normalizeDrafts } from "@/lib/finance/transactions";
import { trackTurnData } from "@/lib/conversation/turn-data";
import type { StudioDeps } from "@/lib/studio/handle";
import { expense, NOW, profile } from "./helpers";

const mocks = vi.hoisted(() => ({ requireOwner: vi.fn(), checkInToday: vi.fn() }));
vi.mock("@/lib/web/api", async original => ({ ...await original<typeof import("@/lib/web/api")>(), requireOwner: mocks.requireOwner }));
vi.mock("@/lib/milestones/store", () => ({ checkInToday: mocks.checkInToday }));
const request = (method: string, body: unknown) => new Request("https://alfred.invalid/api/finance", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const category = (userId = "42", name = "Shopping", type: "expense" | "income" = "expense") => ({ categoryId: `${userId}-${name}`, userId, name, type, createdAt: NOW.toISOString() });

describe("custom category consumers", () => {
  let store: MemoryFinanceStore;
  beforeEach(() => {
    store = new MemoryFinanceStore();
    mocks.requireOwner.mockResolvedValue({ profile: profile(), store, settings: { supabase: {} } });
    mocks.checkInToday.mockReset();
  });

  it("uses only saved categories belonging to the draft owner and transaction type", async () => {
    const own = await store.createCategory(category());
    const foreign = await store.createCategory(category("99", "Foreign category"));
    const income = await store.createCategory(category("42", "Royalties", "income"));
    const draft = { transaction_type: "expense" as const, amount: "25.00", currency: "GHS", category: "shopping", description: "Fictional shopping" };
    expect(normalizeDrafts([draft], profile(), "2026-10-11", [own, foreign, income])).toMatchObject({ ok: true, drafts: [{ category: "Shopping" }] });
    // Another person's category is never reused: the same name becomes this owner's own new category when the payment is saved.
    expect(normalizeDrafts([{ ...draft, category: "Foreign category" }], profile(), "2026-10-11", [own, foreign])).toMatchObject({ ok: true, drafts: [{ category: "Foreign category" }] });
    expect(normalizeDrafts([{ ...draft, category: "Royalties" }], profile(), "2026-10-11", [income]).ok).toBe(false);
  });

  it("accepts an owner's custom budget category without allowing client ownership or category invention", async () => {
    await store.createCategory(category());
    await store.createCategory(category("99", "Private category"));
    const input = { category: "shopping", amount: "2000", period: "2026-11", userId: "99", currency: "USD" };
    expect((await saveBudget(request("POST", input))).status).toBe(200);
    expect(await store.listBudgets("42")).toMatchObject([{ category: "Shopping", amount: "2000.00", currency: "GHS", userId: "42" }]);
    expect(await store.listBudgets("99")).toEqual([]);
    for (const name of ["Private category", "Invented category"]) expect((await saveBudget(request("POST", { ...input, category: name }))).status).toBe(400);
  });

  it("keeps edits to categories the owner has", async () => {
    await store.createCategory(category());
    await store.createCategory(category("99", "Private category"));
    const row = await store.appendTransaction(expense());
    expect((await editTransaction(request("PATCH", { transactionId: row.transactionId, changes: { category: "Shopping" } }))).status).toBe(200);
    expect((await store.listTransactions("42"))[0].category).toBe("Shopping");
    // Another person's category is never reused: the edit makes a category of this person's own instead.
    expect((await editTransaction(request("PATCH", { transactionId: row.transactionId, changes: { category: "Private category" } }))).status).toBe(200);
    const own = (await store.listCategories("42")).find(item => item.name === "Private category");
    expect(own?.categoryId).not.toBe("99-Private category");
    expect((await store.listCategories("99")).map(item => item.name)).toEqual(["Private category"]);
    expect((await editTransaction(request("PATCH", { transactionId: row.transactionId, changes: { category: "" } }))).status).toBe(400);
  });

  it("adds a payment filled in by hand, once per request id", async () => {
    const body = { requestId: "7f9c2a52-3b0e-4c4b-9d3c-1a2b3c4d5e6f", transactionType: "expense", amount: "48", description: "Bolt to work", category: "transport", paymentMethod: "MoMo", date: "2026-10-11" };
    expect((await addTransaction(request("POST", body))).status).toBe(200);
    expect((await addTransaction(request("POST", body))).status).toBe(200);
    const rows = (await store.listTransactions("42")).filter(item => item.status === "active");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: "48.00", category: "Transport", description: "Bolt to work", paymentMethod: "MoMo", transactionDate: "2026-10-11", type: "expense" });
    // A payment they filled in themselves earns today for Milestones.
    expect(mocks.checkInToday).toHaveBeenCalledWith({}, expect.objectContaining({ ownerId: "42", source: "log" }));
  });

  it("makes a new category with its icon and colour when a payment names one", async () => {
    const response = await addTransaction(request("POST", { requestId: "0d6f1e3a-8c47-4f2b-a5d9-6e7f8a9b0c1d", transactionType: "expense", amount: "60.00", description: "Kofi's", category: "Haircuts", categoryStyle: { icon: "scissors", tone: "rent" } }));
    expect(response.status).toBe(200);
    expect(await store.listCategories("42")).toMatchObject([{ name: "Haircuts", type: "expense", icon: "scissors", tone: "rent" }]);
    expect((await store.listTransactions("42"))[0].category).toBe("Haircuts");
  });

  it("turns away a bad amount or a made-up icon without saving", async () => {
    const base = { requestId: "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d", transactionType: "expense", description: "Lunch", category: "Food" };
    expect((await addTransaction(request("POST", { ...base, amount: "-5" }))).status).toBe(400);
    expect((await addTransaction(request("POST", { ...base, amount: "5", categoryStyle: { icon: "rocket" } }))).status).toBe(400);
    expect(await store.listTransactions("42")).toHaveLength(0);
  });

  it("makes a new category when an edit moves a payment into one", async () => {
    const row = await store.appendTransaction(expense());
    expect((await editTransaction(request("PATCH", { transactionId: row.transactionId, changes: { category: "Haircuts", categoryStyle: { icon: "scissors" } } }))).status).toBe(200);
    expect((await store.listTransactions("42"))[0].category).toBe("Haircuts");
    expect(await store.listCategories("42")).toMatchObject([{ name: "Haircuts", icon: "scissors" }]);
  });

  it("changes how a payment was paid", async () => {
    const row = await store.appendTransaction(expense());
    expect((await editTransaction(request("PATCH", { transactionId: row.transactionId, changes: { paymentMethod: "MoMo" } }))).status).toBe(200);
    expect((await store.listTransactions("42"))[0].paymentMethod).toBe("MoMo");
    expect((await editTransaction(request("PATCH", { transactionId: row.transactionId, changes: { paymentMethod: "x".repeat(61) } }))).status).toBe(400);
  });

  it("invalidates turn snapshots after category creation and its combined budget write", async () => {
    const tracked = trackTurnData({ store } as unknown as StudioDeps);
    const before = tracked.deps.store.listCategories!("42");
    expect(await before).toEqual([]);
    await tracked.deps.store.createCategory!(category(), { budgetId: "fictional-budget", userId: "42", category: "Shopping", amount: "2000.00", currency: "GHS", period: "2026-11", createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() });
    expect(tracked.changed()).toBe(true);
    expect(tracked.deps.store.listCategories!("42")).not.toBe(before);
    expect(await tracked.deps.store.listCategories!("42")).toHaveLength(1);
    expect(await store.listBudgets("42")).toHaveLength(1);
  });
});
