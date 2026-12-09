// Several automation texts can wait at once: each card in Chat offers its own
// buttons, and a tap on any of them files only that card's text.
import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog, type ChatMessageRecord } from "@/lib/accounts/messages";
import { ingestBankText, type IngestDeps } from "@/lib/bank/ingest";
import { logOvernight } from "@/lib/bank/holds";
import { noticeKey, noticeOf } from "@/lib/bank/notices";
import { MemoryBankStore, type BankMessage } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { handleProfileTurn, waitingNoticeChoices, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

const TO_RUKAYA = "Payment made for GHS 18.50 to RUKAYA ISSIFU Current Balance: GHS 610.40 . Available Balance: GHS 610.40. Reference: G. Transaction ID: 90806991210. Fee charged: GHS0.38 Tax charged: 0.";
const FROM_KOFI = "Payment received for GHS 40.00 from KOFI MENSAH Current Balance: GHS 384.94 . Available Balance: GHS 384.94. Reference: . Transaction ID: 92300000041. TRANSACTION FEE: 0.00";

function setup() {
  const owner = profile(42);
  const bank = new MemoryBankStore();
  const store = new MemoryFinanceStore();
  const messages = new MemoryMessageLog();
  const redrawNotices = vi.fn(async () => 1);
  let sequence = 0;
  const now = new Date("2026-10-25T10:30:00.000Z");
  const deps: StudioDeps = {
    settings: {
      ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
      supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
      authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto",
    },
    bank, store, messages, interpret: vi.fn(), now: () => now, redrawNotices,
    createId: () => `7a1b2c3d-3333-4333-8333-${String(++sequence).padStart(12, "0")}`,
    createActionId: () => "synthetic-action",
  };
  const ingest: IngestDeps = { bank, ledger: store, now: new Date("2026-10-25T10:00:00.000Z"), createId: deps.createId };
  bank.now = () => ingest.now;
  /** A text from the automation, and its waiting card in Chat. */
  const arrive = async (text: string, at: string): Promise<{ message: BankMessage; card: ChatMessageRecord }> => {
    ingest.now = new Date(at);
    const message = (await ingestBankText(ingest, owner, text, { channel: "shortcut", receivedAt: ingest.now })).outcomes[0].message;
    const paymentNotice = { bankMessageId: message.id, requiresPurpose: true };
    const saved = await messages.append({ ownerId: owner.profileId, role: "assistant", channel: "web", body: "What was this for?", clientId: noticeKey(owner.profileId, message.id), intent: `automation:${message.direction === "in" ? "incoming" : "outgoing"}-payment`, paymentNotice });
    return { message, card: { ...saved, notice: noticeOf(message) } };
  };
  return { owner, bank, store, deps, ingest, redrawNotices, arrive };
}

const codes = (choices: { choice?: string }[][] | undefined) => (choices ?? []).flat().flatMap((item) => item.choice ? [item.choice] : []);

describe("two automation texts waiting at once", () => {
  it("each card gets its own buttons, and answering the older one files only it", async () => {
    const { owner, bank, store, deps, redrawNotices, arrive } = setup();
    const older = await arrive(TO_RUKAYA, "2026-10-25T10:00:00.000Z");
    const newer = await arrive(FROM_KOFI, "2026-10-25T10:05:00.000Z");
    expect(older.message.status).toBe("needs_label");
    expect(newer.message.status).toBe("needs_label");

    const both = await waitingNoticeChoices(owner, deps, [older.card, newer.card]);
    expect([...both.keys()]).toEqual([older.message.id, newer.message.id]);
    expect(codes(both.get(older.message.id)).length).toBeGreaterThan(0);
    expect(codes(both.get(older.message.id)).every((code) => code.startsWith(`b:${older.message.id}:`))).toBe(true);
    expect(codes(both.get(newer.message.id)).every((code) => code.startsWith(`b:${newer.message.id}:`))).toBe(true);
    // Each card's own "Always for" payee.
    expect(both.get(older.message.id)!.flat().find((item) => item.remember)?.remember).toBe("Rukaya Issifu");
    expect(both.get(newer.message.id)!.flat().find((item) => item.remember)?.remember).toBe("Kofi Mensah");

    // A tap is bound to the card it was on: the older card's button never files under the newer card's binding.
    const tap = codes(both.get(older.message.id))[0];
    const crossed = await handleProfileTurn(owner, { choice: tap, clientId: "crossed", replyToPayment: newer.card.paymentNotice }, deps);
    expect(crossed.ledgerChanged).toBe(false);
    expect((await bank.getMessage(owner.profileId, older.message.id))?.status).toBe("needs_label");

    // The older card's first category, tapped from that card while the newer card is the one the conversation ends on.
    const reply = await handleProfileTurn(owner, { choice: tap, clientId: "answer-older", replyToPayment: older.card.paymentNotice }, deps);
    expect(reply.text.startsWith("✓")).toBe(true);
    expect((await bank.getMessage(owner.profileId, older.message.id))?.status).toBe("recorded");
    expect((await bank.getMessage(owner.profileId, newer.message.id))?.status).toBe("needs_label");
    expect((await store.listTransactions(owner.profileId)).filter((row) => row.status === "active").map((row) => row.amount).sort()).toEqual(["0.38", "18.50"]);
    // The answered card comes back to be drawn again, closed.
    expect(redrawNotices).toHaveBeenCalledWith(owner.profileId, [older.message.id]);
    expect(reply.messages?.map((message) => message.clientId)).toEqual([noticeKey(owner.profileId, older.message.id), "answer-older", "answer-older"]);

    // The newer card keeps its buttons; the older one has none left.
    const after = await waitingNoticeChoices(owner, deps, [older.card, newer.card]);
    expect([...after.keys()]).toEqual([newer.message.id]);
  });

  it("gives a card logged at midnight no buttons, even read from history drawn while it waited", async () => {
    const { owner, deps, ingest, arrive } = setup();
    const waiting = await arrive(TO_RUKAYA, "2026-10-25T10:00:00.000Z");
    ingest.now = new Date("2026-10-26T00:01:00.000Z");
    expect((await logOvernight(ingest, owner)).map((message) => message.status)).toEqual(["recorded"]);
    expect((await waitingNoticeChoices(owner, deps, [waiting.card])).size).toBe(0);
  });

  it("offers nothing when no card waits, without reading a single text", async () => {
    const { owner, bank, deps } = setup();
    const read = vi.spyOn(bank, "getMessage");
    expect((await waitingNoticeChoices(owner, deps, [])).size).toBe(0);
    expect(read).not.toHaveBeenCalled();
  });
});
