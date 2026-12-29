import { describe, expect, it } from "vitest";

import { changeReason } from "@/lib/bank/change-reason";
import { logOvernight } from "@/lib/bank/holds";
import { applyLabel, ingestBankText, undoLabels, type IngestDeps } from "@/lib/bank/ingest";
import { labelButtons } from "@/lib/bank/notify";
import { MemoryBankStore } from "@/lib/bank/store";
import { toLedgerRows } from "@/lib/finance/analytics";
import { budgetCategory } from "@/lib/finance/budget-save";
import { validateCategoryName } from "@/lib/finance/categories";
import { MemoryLoanStore } from "@/lib/finance/loans";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { expense, profile } from "./helpers";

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
  const arrive = async (text: string, at: string) => {
    deps.now = new Date(at);
    return (await ingestBankText(deps, owner, text, { channel: "shortcut", receivedAt: deps.now })).outcomes[0];
  };
  const active = async () => (await ledger.listTransactions(owner.profileId)).filter((row) => row.status === "active").map((row) => [row.category, row.amount]);
  return { bank, ledger, deps, owner, arrive, active };
}

describe("an automation text nothing explains", () => {
  it("is logged at once with no category, and offers Between my accounts either way", async () => {
    const { arrive, active } = setup();
    const out = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    expect(out).toMatchObject({ outcome: "needs_label", message: { status: "needs_label", transactionId: expect.any(String) } });
    expect(await active()).toEqual([["Fees", "0.38"], ["Money out", "18.50"]]);
    const into = await arrive(FROM_KOFI("92300000041"), "2026-10-25T10:05:00.000Z");
    expect(into.outcome).toBe("needs_label");
    expect(await active()).toContainEqual(["Money in", "40.00"]);
    for (const message of [out.message, into.message]) {
      expect(labelButtons(message).flat()).toContainEqual({ text: "Between my accounts", callbackData: `b:${message.id}:t`, remember: message.direction === "out" ? "Rukaya Issifu" : "Kofi Mensah" });
    }
  });

  it("logs a well-known merchant without guessing its category", async () => {
    const { arrive, active } = setup();
    expect((await arrive(ECG, "2026-10-25T10:00:00.000Z")).outcome).toBe("needs_label");
    expect(await active()).toEqual([["Money out", "100.00"]]);
  });
});

describe("a text logged just after midnight, pasted again with its real date", () => {
  it("moves the payment and its fee to the day it happened, and keeps them there once answered", async () => {
    const { deps, owner, arrive, ledger } = setup();
    const first = await arrive(TO_RUKAYA("90806991299"), "2026-12-01T00:00:20.000Z");
    deps.now = new Date("2026-12-01T09:00:00.000Z");
    await ingestBankText(deps, owner, `30 Nov at 11:58 PM\n${TO_RUKAYA("90806991299")}`, { channel: "manual", receivedAt: deps.now });
    await applyLabel(deps, owner, first.message.id, { kind: "category", category: "Food" });
    const rows = (await ledger.listTransactions(owner.profileId)).filter((row) => row.status === "active");
    expect(rows.map((row) => [row.category, row.transactionDate]).sort()).toEqual([["Fees", "2026-11-30"], ["Food", "2026-11-30"]]);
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
  it("stops asking about texts from before that midnight, leaves the same entries, and changes nothing the second time", async () => {
    const { deps, owner, arrive, active, bank } = setup();
    await arrive(ECG, "2026-10-25T09:00:00.000Z");
    await arrive(FROM_KOFI("92300000041"), "2026-10-25T23:30:00.000Z");
    const after = await arrive(TO_RUKAYA("90806991210"), "2026-10-26T00:10:00.000Z");
    deps.now = new Date("2026-10-26T00:20:00.000Z");
    expect((await logOvernight(deps, owner)).map((message) => message.status)).toEqual(["recorded", "recorded"]);
    const entries = [["Money out", "100.00"], ["Money in", "40.00"], ["Fees", "0.38"], ["Money out", "18.50"]];
    expect(await active()).toEqual(entries);
    expect((await bank.getMessage(owner.profileId, after.message.id))?.status).toBe("needs_label");
    expect(await logOvernight(deps, owner)).toEqual([]);
    expect(await active()).toEqual(entries);
  });

  it("waits for the person's midnight, not the server's", async () => {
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

describe("the one entry a text is logged as", () => {
  const rows = async (ledger: MemoryFinanceStore) => (await ledger.listTransactions("42")).filter((row) => !row.sourceUpdateId.endsWith(":fee"));

  it("takes the answer in place, and a second answer never adds another", async () => {
    const { deps, owner, arrive, ledger } = setup();
    const { message } = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    expect(await applyLabel(deps, owner, message.id, { kind: "category", category: "Food" }, { learn: false })).toMatchObject({ ok: true });
    expect(await rows(ledger)).toEqual([expect.objectContaining({ transactionId: message.transactionId, status: "active", category: "Food", amount: "18.50", description: "Payment to Rukaya Issifu" })]);
    expect(await applyLabel(deps, owner, message.id, { kind: "category", category: "Transport" })).toEqual({ ok: false, text: "That one is already sorted." });
    expect(await changeReason(deps, owner, message.id, "Transport")).toMatchObject({ ok: true });
    expect(await rows(ledger)).toEqual([expect.objectContaining({ transactionId: message.transactionId, category: "Transport" })]);
  });

  it("keeps an amount and name the person already corrected", async () => {
    const { deps, owner, arrive, ledger } = setup();
    const { message } = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    await ledger.updateTransaction(owner.profileId, message.transactionId!, { amount: "17.00", description: "Waakye" });
    await applyLabel(deps, owner, message.id, { kind: "category", category: "Food" }, { learn: false });
    expect(await rows(ledger)).toEqual([expect.objectContaining({ category: "Food", amount: "17.00", description: "Waakye" })]);
  });

  it("leaves the totals when it was the person's own money, and comes back as the same entry", async () => {
    const { deps, owner, arrive, ledger } = setup();
    const { message } = await arrive(FROM_KOFI("92300000041"), "2026-10-25T10:00:00.000Z");
    expect(await changeReason(deps, owner, message.id, "Between my accounts")).toMatchObject({ ok: true });
    expect(await rows(ledger)).toEqual([expect.objectContaining({ status: "deleted" })]);
    expect(await changeReason(deps, owner, message.id, "Gift")).toMatchObject({ ok: true });
    expect(await rows(ledger)).toEqual([expect.objectContaining({ transactionId: message.transactionId, status: "active", type: "income", category: "Gift", amount: "40.00" })]);
  });

  it.each([
    ["money handled for someone else", { kind: "pass_through" as const }],
    ["money lent", { kind: "lent" as const, person: "Ama Mensah" }],
  ])("stops counting when it was %s, and undo counts it again", async (_label, label) => {
    const { deps, owner, arrive, active } = setup();
    const loans = new MemoryLoanStore();
    const { message } = await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    const done = await applyLabel({ ...deps, loans }, owner, message.id, label);
    if (!done.ok) throw new Error(done.text);
    expect(await active()).toEqual([["Fees", "0.38"]]);
    await undoLabels({ ...deps, loans }, owner, done.changes);
    expect(await active()).toEqual([["Fees", "0.38"], ["Money out", "18.50"]]);
    expect(await deps.bank.getMessage(owner.profileId, message.id)).toMatchObject({ status: "needs_label", transactionId: message.transactionId });
  });

  it("isn't logged again when the same text arrives twice", async () => {
    const { deps, owner, arrive, active } = setup();
    await arrive(TO_RUKAYA("90806991210"), "2026-10-25T10:00:00.000Z");
    expect(await ingestBankText(deps, owner, TO_RUKAYA("90806991210"), { channel: "shortcut", receivedAt: deps.now })).toMatchObject({ duplicates: 1, outcomes: [] });
    expect(await active()).toEqual([["Fees", "0.38"], ["Money out", "18.50"]]);
  });

  it("gives way to the entry the person types in by hand, the same day", async () => {
    const { deps, owner, arrive, active, ledger, bank } = setup();
    const { message } = await arrive(FROM_KOFI("92300000041"), "2026-10-25T10:00:00.000Z");
    const typed = await ledger.appendTransaction({ ...expense({ amount: "40.00", category: "Gift", description: "Kofi", transactionDate: "2026-10-25", createdAt: "2026-10-25T10:05:00.000Z", sourceUpdateId: "web-add:1" }), type: "income", transactionId: "3f2a1c4e-9999-4999-8999-999999999999" });
    await logOvernight(deps, owner);
    expect(await active()).toEqual([["Gift", "40.00"]]);
    expect(await bank.getMessage(owner.profileId, message.id)).toMatchObject({ status: "matched", transactionId: typed.transactionId });
  });

  it("still answers a text from before texts were logged at once", async () => {
    const { deps, owner, active, bank } = setup();
    const old = await bank.insertMessage({ ownerId: owner.profileId, source: "momo", channel: "shortcut", externalId: "90806991210", textHash: "old", direction: "out", kind: "payment", amount: "18.50", fee: "0.00", currency: "GHS", counterparty: "RUKAYA ISSIFU", balance: null, occurredAt: "2026-10-25T09:00:00.000Z", status: "needs_label", raw: TO_RUKAYA("90806991210") });
    expect(await active()).toEqual([]);
    expect(await changeReason(deps, owner, old!.id, "Food")).toMatchObject({ ok: true });
    expect(await active()).toEqual([["Food", "18.50"]]);
  });
});

describe("no category yet", () => {
  it("is marked on the row, apart from the category Other", async () => {
    const { arrive, ledger } = setup();
    await arrive(FROM_KOFI("92300000041"), "2026-10-25T10:00:00.000Z");
    await ledger.appendTransaction({ ...expense({ amount: "5.00", category: "Other", transactionDate: "2026-10-25" }), type: "income" });
    const rows = toLedgerRows(await ledger.listTransactions("42"));
    expect(rows.find((row) => row.category === "Money in")?.uncategorized).toBe(true);
    expect(rows.find((row) => row.category === "Other")).not.toHaveProperty("uncategorized");
  });

  it("can't be taken as the name of a category, so no budget counts it", () => {
    expect(validateCategoryName("money out", "expense")).toMatchObject({ ok: false });
    expect(budgetCategory("Money out", [])).toMatchObject({ ok: false });
  });
});
