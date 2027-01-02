import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireOwner: vi.fn(), checkInToday: vi.fn(), changeTextReason: vi.fn(), applyLabel: vi.fn(), undoLabels: vi.fn(), takeUndo: vi.fn() }));
vi.mock("@/lib/web/api", async (original) => ({ ...(await original<typeof import("@/lib/web/api")>()), requireOwner: mocks.requireOwner }));
vi.mock("@/lib/bank/switch", () => ({ bankTextsOn: () => true, bankTextsOff: vi.fn() }));
vi.mock("@/lib/bank/service", async (original) => ({ ...(await original<typeof import("@/lib/bank/service")>()), changeTextReason: mocks.changeTextReason }));
vi.mock("@/lib/milestones/store", async (original) => ({ ...(await original<typeof import("@/lib/milestones/store")>()), checkInToday: mocks.checkInToday }));

import { PATCH } from "@/app/api/transactions/route";
import { POST as saveReason } from "@/app/api/bank/reason/route";
import { POST as review } from "@/app/api/bank/review/route";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { chatChoices } from "@/lib/accounts/chat-choices";
import type { InterpretRequest } from "@/lib/ai/model";
import { ingestBankText } from "@/lib/bank/ingest";
import { askNext, currentQuestion } from "@/lib/bank/reply";
import * as bankStore from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import type { InterpretedAction } from "@/lib/finance/schemas";
import type { MilestoneNote } from "@/lib/milestones/progress";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { expense, profile } from "./helpers";

const NOW = new Date("2026-12-05T10:02:00.000Z");
const NOTE: MilestoneNote = { kind: "week", done: ["2026-12-05"], title: "1 of 7 days this week", sub: "Two more to reach your weekly goal.", chip: null };
const PAID = "Payment made for GHS 40.00 to KOFI BOATENG Current Balance: GHS 1512.11 . Available Balance: GHS 1512.11. Reference: . Transaction ID: 92694674831. Fee charged: GHS0.00";
const ID = "3f2a1c4e-1111-4111-8111-111111111111";
const send = (method: string, body: unknown) => new Request("https://alfred.invalid/api", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => vi.clearAllMocks());

describe("changing a payment's category in the app", () => {
  const change = async (from: { sourceUpdateId: string; category: string }, changes: object) => {
    const store = new MemoryFinanceStore();
    await store.appendTransaction(expense({ transactionId: ID, ...from }));
    mocks.requireOwner.mockResolvedValue({ profile: profile(), store, settings: { supabase: {} } });
    expect((await PATCH(send("PATCH", { transactionId: ID, changes }))).status).toBe(200);
    return mocks.checkInToday.mock.calls.length;
  };
  const automatic = { sourceUpdateId: "bank:fictional", category: "Money out" };

  it("counts as today's check-in on an automatic payment", async () => {
    expect(await change(automatic, { category: "Food" })).toBe(1);
    expect(mocks.checkInToday).toHaveBeenCalledWith({}, expect.objectContaining({ ownerId: "42", source: "log" }));
  });

  it.each([
    ["the category stays the same", { ...automatic, category: "Food" }, { category: "Food" }],
    ["only the name changes", automatic, { description: "Lunch with Ama" }],
    ["the payment was typed by hand", { sourceUpdateId: "update:1:0", category: "Food" }, { category: "Transport" }],
  ])("doesn't count when %s", async (_, from, changes) => {
    expect(await change(from, changes)).toBe(0);
  });
});

describe("saying what a payment text was for", () => {
  const choose = () => saveReason(send("POST", { bankMessageId: ID, choice: "Food" }));
  beforeEach(() => mocks.requireOwner.mockResolvedValue({ profile: profile(), store: new MemoryFinanceStore(), settings: { supabase: {} } }));

  it("counts once it is saved", async () => {
    mocks.changeTextReason.mockResolvedValue({ ok: true, text: "Filed." });
    expect((await choose()).status).toBe(200);
    expect(mocks.checkInToday).toHaveBeenCalledTimes(1);
  });

  it("doesn't count when nothing was saved", async () => {
    mocks.changeTextReason.mockResolvedValue({ ok: false, text: "It's already Food." });
    expect((await choose()).status).toBe(409);
    expect(mocks.checkInToday).not.toHaveBeenCalled();
  });
});

describe("sorting payments in Review", () => {
  it("counts sorting, and not taking it back", async () => {
    const store = new MemoryFinanceStore(), bank = new bankStore.MemoryBankStore(), owner = profile();
    vi.spyOn(bankStore, "createSupabaseBankStore").mockReturnValue(bank);
    mocks.requireOwner.mockResolvedValue({ profile: owner, store, settings: { supabase: {} } });
    await ingestBankText({ bank, ledger: store, now: NOW, createId: () => ID }, owner, PAID, { channel: "mac" });
    const [message] = await bank.listMessages(owner.profileId, "needs_label");
    expect((await review(send("POST", { action: "category", messageIds: [message.id], category: "Food" }))).status).toBe(200);
    expect(mocks.checkInToday).toHaveBeenCalledTimes(1);
    expect((await review(send("POST", { action: "undo" }))).status).toBe(200);
    expect(mocks.checkInToday).toHaveBeenCalledTimes(1);
  });
});

describe("filing a payment in Chat", () => {
  async function chat() {
    const owner = profile(42), bank = new bankStore.MemoryBankStore(), store = new MemoryFinanceStore(), messages = new MemoryMessageLog();
    let ids = 0;
    const createId = () => `7a1b2c3d-4444-4444-8444-${String(++ids).padStart(12, "0")}`;
    const interpret = vi.fn(async (_: InterpretRequest): Promise<InterpretedAction> => ({ type: "chat", message: "Which one?" }));
    const checkIn = vi.fn<NonNullable<StudioDeps["checkIn"]>>(async () => NOTE);
    const deps: StudioDeps = {
      settings: {
        ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto",
      },
      bank, store, messages, interpret, checkIn, now: () => NOW, createId, createActionId: () => "fictional-action",
    };
    return { owner, bank, store, messages, interpret, checkIn, deps, ingest: { bank, ledger: store, now: NOW, createId } };
  }

  it("counts a tapped category, shows the card under the answer, and doesn't count undo", async () => {
    const { owner, deps, ingest, checkIn } = await chat();
    await ingestBankText(ingest, owner, PAID, { channel: "mac" });
    await askNext(ingest, owner);
    const choice = chatChoices((await currentQuestion(ingest, owner))?.buttons).flat().find((item) => item.label === "Transport")!.choice!;
    const filed = await handleProfileTurn(owner, { choice, clientId: "category-tap-0001" }, deps);
    expect(checkIn).toHaveBeenCalledWith(owner.profileId, owner.timezone, NOW, "log");
    expect(filed.messages?.at(-1)?.milestone).toEqual(NOTE);
    const undone = await handleProfileTurn(owner, { text: "undo", clientId: "category-undo-0001" }, deps);
    expect(undone.text).toContain("Undone");
    expect(checkIn).toHaveBeenCalledTimes(1);
  });

  it("counts a category typed under an automatic payment's card, with no model call", async () => {
    const { owner, bank, store, messages, deps, checkIn, interpret } = await chat();
    const message = (await bank.insertMessage({
      ownerId: owner.profileId, source: "momo", channel: "shortcut", externalId: null, direction: "out", kind: "payment", amount: "25.00", fee: "0.00", currency: "GHS",
      counterparty: "AKUA SAMPLE", balance: null, occurredAt: NOW.toISOString(), status: "recorded", raw: "Fictional alert", textHash: "fictional",
    }))!;
    await store.appendTransaction(expense({ transactionId: ID, amount: "25.00", category: "Money out", sourceUpdateId: `bank:${message.id}` }));
    await bank.updateMessage(owner.profileId, message.id, { transactionId: ID });
    const paymentNotice = { bankMessageId: message.id, requiresPurpose: false };
    await messages.append({ ownerId: owner.profileId, role: "assistant", channel: "web", body: "Logged GH₵25.00 to Akua Sample.", clientId: "fictional-notice", intent: "automation:outgoing-payment", paymentNotice });
    const filed = await handleProfileTurn(owner, { text: "Food", clientId: "category-typed-0001", replyToPayment: paymentNotice }, deps);
    expect((await store.listTransactions(owner.profileId))[0].category).toBe("Food");
    expect(checkIn).toHaveBeenCalledTimes(1);
    expect(filed.messages?.at(-1)?.milestone).toEqual(NOTE);
    expect(interpret).not.toHaveBeenCalled();
  });

  it.each([["bank:fictional", 1], ["update:1:0", 0]])("counts a confirmed correction only on an automatic payment (%s)", async (sourceUpdateId, times) => {
    const { owner, store, deps, checkIn, interpret } = await chat();
    await store.appendTransaction(expense({ transactionId: ID, sourceUpdateId, transactionDate: "2026-12-05" }));
    interpret.mockResolvedValue({ type: "correct_transaction", transaction_id: ID, description_query: null, changes: { category: "Transport", amount: null, description: null, date: null, transaction_type: null } } as unknown as InterpretedAction);
    const card = await handleProfileTurn(owner, { text: "Change my lunch payment to transport", clientId: "correct-0001" }, deps);
    await handleProfileTurn(owner, { decision: "confirm", actionId: card.actionId!, clientId: "correct-yes-0001" }, deps);
    expect((await store.listTransactions(owner.profileId))[0].category).toBe("Transport");
    expect(checkIn).toHaveBeenCalledTimes(times);
  });
});
