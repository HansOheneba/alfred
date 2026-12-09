// Every text the iPhone automation picks up waits for the person's reason;
// what's still waiting at their midnight is logged as Alfred's best guess.
import { describe, expect, it, vi } from "vitest";

import { MemoryMessageLog } from "@/lib/accounts/messages";
import { logOvernight } from "@/lib/bank/holds";
import { applyLabel, ingestBankText, undoLabels, type IngestDeps } from "@/lib/bank/ingest";
import { labelButtons } from "@/lib/bank/notify";
import { noticeKey } from "@/lib/bank/notices";
import { MemoryBankStore } from "@/lib/bank/store";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER } from "@/lib/config";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { handleProfileTurn, type StudioDeps } from "@/lib/studio/handle";
import { profile } from "./helpers";

const TO_RUKAYA = (id: string, amount = "18.50") =>
  `Payment made for GHS ${amount} to RUKAYA ISSIFU Current Balance: GHS 610.40 . Available Balance: GHS 610.40. Reference: G. Transaction ID: ${id}. Fee charged: GHS0.38 Tax charged: 0.`;
const FROM_KOFI = (id: string) =>
  `Payment received for GHS 40.00 from KOFI MENSAH Current Balance: GHS 384.94 . Available Balance: GHS 384.94. Reference: . Transaction ID: ${id}. TRANSACTION FEE: 0.00`;
const ECG = "Your payment of GHS 100.00 to ECG PREPAID has been completed at 2026-10-24 09:00:00. Your new balance: GHS 243.94. Fee was GHS 0.00. Financial Transaction Id: 92282961299.";

function setup(timezone = "Africa/Accra") {
  const bank = new MemoryBankStore();
  const ledger = new MemoryFinanceStore();
  let sequence = 0;
  const deps: IngestDeps = { bank, ledger, now: new Date("2026-10-25T10:00:00.000Z"), createId: () => `7a1b2c3d-1111-4111-8111-${String(++sequence).padStart(12, "0")}` };
  bank.now = () => deps.now;
  const owner = profile(42, { timezone });
  /** A text arriving from the automation at a given time. */
  const arrive = async (text: string, at: string) => {
    deps.now = new Date(at);
    return (await ingestBankText(deps, owner, text, { channel: "shortcut", receivedAt: deps.now })).outcomes[0];
  };
  const active = async () => (await ledger.listTransactions(owner.profileId)).filter((row) => row.status === "active").map((row) => [row.category, row.amount]);
  return { bank, ledger, deps, owner, arrive, active };
}

describe("an automation text nothing explains", () => {
  it("waits for a reason with nothing counted but the fee, and offers Between my accounts either way", async () => {
    const { arrive, active } = setup();
    const out = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    expect(out).toMatchObject({ outcome: "needs_label", message: { status: "needs_label", transactionId: null } });
    expect(await active()).toEqual([["Fees", "0.38"]]);
    const into = await arrive(FROM_KOFI("92300000041"), "2026-10-25T10:05:00.000Z");
    expect(into.outcome).toBe("needs_label");
    for (const message of [out.message, into.message]) {
      expect(labelButtons(message).flat()).toContainEqual({ text: "Between my accounts", callbackData: `b:${message.id}:t`, remember: message.direction === "out" ? "Rukaya Issifu" : "Kofi Mensah" });
    }
  });

  it("waits even for a well-known merchant, which a screenshot still files at once", async () => {
    const { arrive, active } = setup();
    expect((await arrive(ECG, "2026-10-25T10:00:00.000Z")).outcome).toBe("needs_label");
    expect(await active()).toEqual([]);
  });
});

describe("Between my accounts", () => {
  it("with Always on, files the payee's next text as a transfer with no question, keeping its fee", async () => {
    const { deps, owner, arrive, active, bank } = setup();
    const first = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    const done = await applyLabel({ ...deps, remember: true }, owner, first.message.id, { kind: "transfer" });
    expect(done).toMatchObject({ ok: true, text: "Noted. GH₵18.50 moved between your accounts, so it isn't counted as income or spending. The GH₵0.38 fee still counts under Fees. I'll do the same for Rukaya Issifu from now on." });
    const next = await arrive(TO_RUKAYA("90806991211", "12.00"), "2026-10-25T11:00:00.000Z");
    expect(next).toMatchObject({ outcome: "transfer", message: { status: "transfer", kind: "transfer_own" } });
    expect(await active()).toEqual([["Fees", "0.38"], ["Fees", "0.38"]]);
    // Undo forgets the payee again.
    if (!done.ok) throw new Error("label failed");
    await undoLabels(deps, owner, done.changes);
    expect(bank.rules.size).toBe(0);
  });

  it("without Always, applies once: the payee's next text still waits", async () => {
    const { deps, owner, arrive, bank } = setup();
    const first = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    const done = await applyLabel({ ...deps, remember: false }, owner, first.message.id, { kind: "transfer" });
    expect(done.ok && done.text).not.toContain("from now on");
    expect(bank.rules.size).toBe(0);
    expect(bank.names).toEqual([]);
    expect((await arrive(TO_RUKAYA("90806991211", "12.00"), "2026-10-25T11:00:00.000Z")).outcome).toBe("needs_label");
  });

  it("on a text already logged at midnight, takes it out of spending, keeps the fee, and undo puts it back", async () => {
    const { deps, owner, arrive, active } = setup();
    const out = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    deps.now = new Date("2026-10-26T00:01:00.000Z");
    await logOvernight(deps, owner);
    expect(await active()).toEqual([["Fees", "0.38"], ["Money out", "18.50"]]);
    const moved = await applyLabel({ ...deps, remember: false }, owner, out.message.id, { kind: "transfer" });
    expect(moved.ok).toBe(true);
    expect(await deps.bank.getMessage(owner.profileId, out.message.id)).toMatchObject({ status: "transfer", kind: "transfer_own", transactionId: null });
    expect(await active()).toEqual([["Fees", "0.38"]]);
    if (!moved.ok) throw new Error("label failed");
    await undoLabels(deps, owner, moved.changes);
    expect(await active()).toEqual([["Fees", "0.38"], ["Money out", "18.50"]]);
  });

  it("is refused on a text the person filed by hand-matching, which isn't the automation's to move", async () => {
    const { deps, owner, arrive } = setup();
    const out = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    await deps.bank.updateMessage(owner.profileId, out.message.id, { status: "matched", transactionId: "7a1b2c3d-9999-4999-8999-000000000001" });
    expect(await applyLabel(deps, owner, out.message.id, { kind: "transfer" })).toEqual({ ok: false, text: "That one is already sorted." });
  });
});

describe("at midnight in the person's own time zone", () => {
  it("logs only texts from before that midnight, as a known merchant or money in or out, and changes nothing the second time", async () => {
    const { deps, owner, arrive, active, bank } = setup();
    await arrive(ECG, "2026-10-25T09:00:00.000Z");
    await arrive(FROM_KOFI("92300000041"), "2026-10-25T23:30:00.000Z");
    const after = await arrive(TO_RUKAYA("90806991210"), "2026-10-26T00:10:00.000Z");
    deps.now = new Date("2026-10-26T00:20:00.000Z");
    expect((await logOvernight(deps, owner)).map((message) => message.status)).toEqual(["recorded", "recorded"]);
    expect(await active()).toEqual([["Fees", "0.38"], ["Money in", "40.00"], ["Utilities", "100.00"]]);
    expect((await bank.getMessage(owner.profileId, after.message.id))?.status).toBe("needs_label");
    expect(await logOvernight(deps, owner)).toEqual([]);
    expect(await active()).toHaveLength(3);
  });

  it("waits for the person's midnight, not the server's", async () => {
    // Auckland is 13 hours ahead in October: 10:30 UTC on the 25th is 23:30 there, and 11:30 UTC is past its midnight.
    const { deps, owner, arrive, active } = setup("Pacific/Auckland");
    await arrive(FROM_KOFI("92300000041"), "2026-10-25T10:30:00.000Z");
    deps.now = new Date("2026-10-25T10:59:00.000Z");
    expect(await logOvernight(deps, owner)).toEqual([]);
    deps.now = new Date("2026-10-25T11:01:00.000Z");
    expect(await logOvernight(deps, owner)).toHaveLength(1);
    expect(await active()).toEqual([["Money in", "40.00"]]);
  });

  it("files a text by a payee the person told Alfred to always file, rather than guessing", async () => {
    const { deps, owner, arrive, active, bank } = setup();
    const waiting = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    await bank.saveRule(owner.profileId, { payeeKey: "rukaya issifu", category: "Food", description: "" });
    deps.now = new Date("2026-10-26T00:01:00.000Z");
    expect(await logOvernight(deps, owner)).toEqual([expect.objectContaining({ id: waiting.message.id, status: "recorded" })]);
    expect(await active()).toEqual([["Fees", "0.38"], ["Food", "18.50"]]);
  });
});

describe("Between my accounts on a logged card in Chat", () => {
  it("takes the payment out of spending and draws its card again", async () => {
    const owner = profile(42);
    const bank = new MemoryBankStore();
    const store = new MemoryFinanceStore();
    const messages = new MemoryMessageLog();
    const redrawNotices = vi.fn(async () => 1);
    let sequence = 0;
    const now = new Date("2026-10-26T09:00:00.000Z");
    const deps: StudioDeps = {
      settings: {
        ai: { apiKey: "synthetic-only", model: "unused", strongModel: "unused" }, google: null,
        supabase: { projectRef: ALFRED_SUPABASE_PROJECT_REF, host: ALFRED_SUPABASE_HOST, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-only" },
        authorizedUserIds: [42], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto",
      },
      bank, store, messages, interpret: vi.fn(), now: () => now, redrawNotices,
      createId: () => `7a1b2c3d-2222-4222-8222-${String(++sequence).padStart(12, "0")}`,
      createActionId: () => "synthetic-action",
    };
    const ingest: IngestDeps = { bank, ledger: store, now: new Date("2026-10-25T10:00:00.000Z"), createId: deps.createId };
    bank.now = () => ingest.now;
    const text = (await ingestBankText(ingest, owner, TO_RUKAYA("90806991210"), { channel: "shortcut" })).outcomes[0].message;
    ingest.now = new Date("2026-10-26T00:01:00.000Z");
    await logOvernight(ingest, owner);
    await messages.append({ ownerId: owner.profileId, role: "assistant", channel: "web", body: "Logged GH₵18.50 to Rukaya Issifu · Money out.", clientId: noticeKey(owner.profileId, text.id), intent: "automation:outgoing-payment", paymentNotice: { bankMessageId: text.id, requiresPurpose: false } });

    const reply = await handleProfileTurn(owner, { choice: `b:${text.id}:t`, clientId: "between-logged-card", replyToPayment: null }, deps);
    expect(reply.text).toBe("✓ Noted. GH₵18.50 moved between your accounts, so it isn't counted as income or spending. The GH₵0.38 fee still counts under Fees.");
    expect(reply.ledgerChanged).toBe(true);
    expect((await store.listTransactions(owner.profileId)).filter((row) => row.status === "active").map((row) => row.category)).toEqual(["Fees"]);
    expect(redrawNotices).toHaveBeenCalledWith(owner.profileId, [text.id]);
    // The card comes back with the reply, so Chat can draw it again in place.
    expect(reply.messages?.map((message) => message.clientId)).toEqual([noticeKey(owner.profileId, text.id), "between-logged-card", "between-logged-card"]);
    expect(bank.rules.size).toBe(0);
  });
});
