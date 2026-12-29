import { describe, expect, it } from "vitest";

import { applyLabel, ingestBankText, labelQuestion, type IngestDeps } from "@/lib/bank/ingest";
import { labelButtons, labelFromCode } from "@/lib/bank/notify";
import { answerLabelReply, type LabelResolver } from "@/lib/bank/reply";
import { MemoryBankStore } from "@/lib/bank/store";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { expense, harness, profile, runUpdate } from "./helpers";

const RUKAYA =
  "Payment made for GHS 18.50 to RUKAYA ISSIFU Current Balance: GHS 610.40 . Available Balance: GHS 610.40. Reference: G. Transaction ID: 90806991210. Fee charged: GHS0.38 Tax charged: 0.";
const RUKAYA_AGAIN =
  "Payment made for GHS 12.00 to RUKAYA ISSIFU Current Balance: GHS 598.40 . Available Balance: GHS 598.40. Reference: . Transaction ID: 90806991999. Fee charged: GHS0.00 Tax charged: 0.";
const OWN =
  "Payment received for GHS 500.00 from HANS OHENEBA ADUSE OPOKU Current Balance: GHS 618.03 . Available Balance: GHS 618.03. Reference: HANS OHENEBA ADUSE OPOKU ,GIPS Transfer from GCB Bank. Transaction ID: 90803989481. TRANSACTION FEE: 0.00";
const LOAN = "Payment received for GHS 515.00 from Loan  Account  Current Balance: GHS 629.28 . Available Balance: GHS 629.28. Reference: . Transaction ID: 90804260790.";

function answersCurrent(label: Parameters<typeof applyLabel>[3]): LabelResolver {
  return async ({ waiting }) => (waiting.current ? [{ messageIds: [waiting.current.id], label }] : []);
}
const FROM_KOFI =
  "Payment received for GHS 40.00 from KOFI MENSAH Current Balance: GHS 384.94 . Available Balance: GHS 384.94. Reference: . Transaction ID: 92300000041. TRANSACTION FEE: 0.00";

const answersNothing: LabelResolver = async () => [];

function setup() {
  const bank = new MemoryBankStore();
  bank.names = ["Hans Oheneba Aduse Opoku"];
  const ledger = new MemoryFinanceStore();
  let sequence = 0;
  const deps: IngestDeps = {
    bank,
    ledger,
    now: new Date("2026-10-25T10:00:00.000Z"),
    createId: () => `7a1b2c3d-1111-4111-8111-${String(++sequence).padStart(12, "0")}`,
  };
  return { bank, ledger, deps, owner: profile(42) };
}

describe("bank ingest", () => {
  it("logs an unknown payee at once with no category, and the fee under Fees", async () => {
    const { deps, ledger, owner } = setup();
    const result = await ingestBankText(deps, owner, RUKAYA, { channel: "shortcut" });
    expect(result.outcomes.map((item) => item.outcome)).toEqual(["needs_label"]);
    const rows = await ledger.listTransactions("42");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ category: "Fees", amount: "0.38", paymentMethod: "MoMo" });
    expect(rows[1]).toMatchObject({ type: "expense", category: "Money out", amount: "18.50", description: "Payment to Rukaya Issifu", paymentMethod: "MoMo", status: "active" });
    expect(result.outcomes[0].message.transactionId).toBe(rows[1].transactionId);
  });

  it("learns a payee once labelled and files the next payment on its own", async () => {
    const { deps, ledger, owner } = setup();
    const first = await ingestBankText(deps, owner, RUKAYA, { channel: "shortcut" });
    const labelled = await applyLabel(deps, owner, first.outcomes[0].message.id, { kind: "category", category: "food", description: "Waakye" });
    expect(labelled.text).toBe("Filed GH₵18.50 under Food. I'll file Rukaya Issifu as Food from now on.");

    const second = await ingestBankText(deps, owner, RUKAYA_AGAIN, { channel: "shortcut" });
    expect(second.outcomes[0]).toMatchObject({ outcome: "recorded", category: "Food" });
    const food = (await ledger.listTransactions("42")).filter((item) => item.category === "Food");
    expect(food.map((item) => [item.amount, item.description])).toEqual([
      ["18.50", "Waakye"],
      ["12.00", "Waakye"],
    ]);
  });

  it("fixes the date of a held message when a dated copy arrives", async () => {
    const { deps, bank, owner } = setup();
    await ingestBankText(deps, owner, RUKAYA, { channel: "screenshot" });
    await ingestBankText(deps, owner, `Yesterday 8:15 AM\n${RUKAYA}`, { channel: "screenshot" });
    expect(bank.messages[0].occurredAt).toBe("2026-10-24T08:15:00.000Z");
  });

  it("keeps two Hubtel withdrawals of the same amount, read apart by their balances", async () => {
    const { deps, bank, owner } = setup();
    const out = (balance: string) => `GHS 1.00 was withdrawn from your Hubtel wallet. Available balance is now GHS ${balance}.`;
    await ingestBankText(deps, owner, out("6,732.65"), { channel: "shortcut" });
    const again = await ingestBankText(deps, owner, out("6,731.65"), { channel: "shortcut" });
    expect(again.duplicates).toBe(0);
    expect(bank.messages.map((message) => message.balance)).toEqual(["6732.65", "6731.65"]);
  });

  it("treats the same wording with no ID as a repeat only within ten minutes", async () => {
    const { deps, bank, owner } = setup();
    const text = "GHS 1.00 was withdrawn from your Hubtel wallet.";
    const at = (minutes: number) => new Date(Date.parse("2026-10-25T10:00:00.000Z") + minutes * 60_000);
    bank.now = () => at(0);
    await ingestBankText(deps, owner, text, { channel: "shortcut", receivedAt: at(0) });
    expect((await ingestBankText(deps, owner, text, { channel: "shortcut", receivedAt: at(3) })).duplicates).toBe(1);
    bank.now = () => at(20);
    expect((await ingestBankText(deps, owner, text, { channel: "shortcut", receivedAt: at(20) })).duplicates).toBe(0);
    expect((await ingestBankText(deps, owner, text, { channel: "shortcut", receivedAt: at(22) })).duplicates).toBe(1);
    expect(bank.messages).toHaveLength(2);
  });

  it("ignores the same message sent twice", async () => {
    const { deps, owner } = setup();
    await ingestBankText(deps, owner, RUKAYA, { channel: "shortcut" });
    const again = await ingestBankText(deps, owner, RUKAYA, { channel: "screenshot" });
    expect(again).toMatchObject({ found: 1, duplicates: 1, outcomes: [] });
  });

  it("treats own-account transfers and loan deposits as neither income nor spending", async () => {
    const { deps, ledger, owner } = setup();
    const result = await ingestBankText(deps, owner, `${OWN}\n${LOAN}`, { channel: "shortcut" });
    expect(result.outcomes.map((item) => item.outcome)).toEqual(["transfer", "loan"]);
    expect(await ledger.listTransactions("42")).toHaveLength(0);
  });

  it("links a payment to something already logged by hand instead of asking", async () => {
    const { deps, ledger, owner } = setup();
    await ledger.appendTransaction(expense({ createdAt: "2026-10-25T09:30:00.000Z", transactionDate: "2026-10-25", amount: "18.50", description: "Waakye" }));
    const result = await ingestBankText(deps, owner, RUKAYA, { channel: "shortcut" });
    expect(result.outcomes[0]).toMatchObject({ outcome: "matched", message: { transactionId: "3f2a1c4e-1111-4111-8111-111111111111" } });
  });

  it("never links money to a payment of the same amount told the day before", async () => {
    const { deps, ledger, owner } = setup();
    await ledger.appendTransaction(expense({ createdAt: "2026-10-24T09:00:00.000Z", transactionDate: "2026-10-24", amount: "18.50", description: "Waakye" }));
    const result = await ingestBankText(deps, owner, RUKAYA, { channel: "shortcut" });
    expect(result.outcomes[0].outcome).toBe("needs_label");
  });

  it("offers the spending categories plus Between my accounts, remembered for the payee like a category", async () => {
    const { deps, owner } = setup();
    const out = (await ingestBankText(deps, owner, RUKAYA, { channel: "shortcut" })).outcomes[0].message;
    const buttons = labelButtons(out).flat();
    expect(buttons.map((button) => button.text)).toEqual(["Food", "Transport", "People", "Personal", "Utilities", "Social", "Subscriptions", "Misc", "Between my accounts"]);
    expect(buttons.at(-1)).toEqual({ text: "Between my accounts", callbackData: `b:${out.id}:t`, remember: "Rukaya Issifu" });
  });

  it("offers Salary, Gift, Refund, Between my accounts and Other for money coming in, each meaning what it says", async () => {
    const { deps, owner } = setup();
    const held = (await ingestBankText(deps, owner, FROM_KOFI, { channel: "shortcut" })).outcomes[0].message;
    const buttons = labelButtons(held).flat().filter((button) => !["From investment", "Lent to me"].includes(button.text));
    expect(buttons.map((button) => button.text)).toEqual(["Salary", "Gift", "Refund", "Between my accounts", "Other"]);
    for (const button of buttons) {
      const label = labelFromCode(held, button.callbackData!.split(":")[2]);
      expect(label).toEqual(button.text === "Between my accounts" ? { kind: "transfer" } : { kind: "category", category: button.text });
    }
  });

  it("files a typed answer to the open question", async () => {
    const { deps, bank, ledger, owner } = setup();
    const held = (await ingestBankText(deps, owner, RUKAYA, { channel: "shortcut" })).outcomes[0].message;
    await bank.updateMessage("42", held.id, { askedAt: deps.now.toISOString() });
    const reply = await answerLabelReply(deps, owner, "that was transport home", answersCurrent({ kind: "category", category: "Transport", description: "Ride home" }));
    expect(reply?.text).toContain("under Transport");
    expect((await ledger.listTransactions("42")).some((item) => item.category === "Transport" && item.description === "Ride home")).toBe(true);
    expect(await answerLabelReply(deps, owner, "how much did I spend", answersNothing)).toBeNull();
  });
});

describe("payees Alfred already understands", () => {
  const PUSH =
    "Your payment of GHS 30.50 to TELECEL PUSH has been completed at 2026-10-24 20:23:55. Your new balance: GHS 343.94. Fee was GHS 0.38 Tax was GHS -. Reference: -. Financial Transaction Id: 92282961231.";

  it("asks who a cross-network push was to, and never learns the channel as a payee", async () => {
    const { deps, bank, owner } = setup();
    const result = await ingestBankText(deps, owner, PUSH, { channel: "screenshot" });
    const held = result.outcomes[0].message;
    expect(result.outcomes[0]).toMatchObject({ outcome: "needs_label", feeRecorded: true });
    expect(labelQuestion(held, "Africa/Accra")).toContain("to a Telecel Cash number (Telecel Push)");
    expect(labelQuestion(held, "Africa/Accra")).toContain("Who was it to, and what for?");
    const labelled = await applyLabel(deps, owner, held.id, { kind: "category", category: "People", description: "Kofi" });
    expect(labelled.text).toBe("Filed GH₵30.50 under People.");
    expect(bank.rules.size).toBe(0);
  });

  it("asks what a payment to a well-known shop was for instead of guessing", async () => {
    const { deps, ledger, owner } = setup();
    const ecg = "Your payment of GHS 100.00 to ECG PREPAID has been completed at 2026-10-24 09:00:00. Your new balance: GHS 243.94. Fee was GHS 0.00. Financial Transaction Id: 92282961299.";
    const result = await ingestBankText(deps, owner, ecg, { channel: "screenshot" });
    expect(result.outcomes[0]).toMatchObject({ outcome: "needs_label" });
    expect(await ledger.listTransactions("42")).toEqual([]);
  });
});

describe("smarter labelling", () => {
  const FROM_ME =
    "Payment received for GHS 50.00 from HANS OHENEBA ADUSE OPOKU Current Balance: GHS 344.94 . Available Balance: GHS 344.94. Reference: test. Transaction ID: 92300000001. TRANSACTION FEE: 0.00";
  const FROM_ME_AGAIN =
    "Payment received for GHS 2.00 from HANS OHENEBA ADUSE OPOKU Current Balance: GHS 346.94 . Available Balance: GHS 346.94. Reference: test. Transaction ID: 92300000002. TRANSACTION FEE: 0.00";

  it("asks whether money from someone with your name is your own, then learns the name", async () => {
    const { deps, bank, owner } = setup();
    bank.names = [];
    const me = { ...owner, preferredName: "Hans" };
    const held = (await ingestBankText(deps, me, FROM_ME, { channel: "shortcut" })).outcomes[0].message;
    expect(labelQuestion(held, "Africa/Accra", "Hans")).toContain("That looks like you. Was it your own money");
    expect(labelButtons(held, "Hans")[0].map((button) => button.text)).toEqual(["Between my accounts"]);

    const done = await applyLabel(deps, me, held.id, { kind: "transfer" });
    expect(done.text).toContain("I'll do the same for Hans Oheneba Aduse Opoku from now on.");
    const next = await ingestBankText(deps, me, FROM_ME_AGAIN, { channel: "shortcut" });
    expect(next.outcomes[0].outcome).toBe("transfer");
  });

  it.each(["0.01", "0.50", "1.00"])("logs a legitimate GH₵%s payment and keeps asking what it was for", async (amount) => {
    const { deps, ledger, owner } = setup();
    const result = await ingestBankText(deps, owner, FROM_ME_AGAIN.replace("GHS 2.00", `GHS ${amount}`).replace("HANS OHENEBA ADUSE OPOKU", "KOFI MENSAH"), { channel: "shortcut" });
    expect(result.outcomes[0].outcome).toBe("needs_label");
    expect(result.outcomes[0].message).toMatchObject({ status: "needs_label", amount });
    expect((await ledger.listTransactions(owner.profileId)).map((row) => [row.category, row.amount])).toEqual([["Money in", amount]]);
  });

  it("never learns a payee from a vague label or from your own name", async () => {
    const { deps, bank, owner } = setup();
    const held = (await ingestBankText(deps, owner, RUKAYA, { channel: "shortcut" })).outcomes[0].message;
    await applyLabel(deps, owner, held.id, { kind: "category", category: "Misc" });
    expect(bank.rules.size).toBe(0);
  });

  const AMOS =
    "Payment made for GHS 31.50 to AMOS SEKYI SAM Current Balance: GHS 374.82 . Available Balance: GHS 374.82. Reference: . Transaction ID: 92243526792. Fee charged: GHS0.00";

  it("answers 'what are those' with every waiting payment, and moves on after each answer", async () => {
    const { deps, owner } = setup();
    await ingestBankText(deps, owner, `Sun, 4 Oct at 8:15 AM\n${RUKAYA}\nMon, 5 Oct at 9:00 AM\n${AMOS}`, { channel: "screenshot" });
    const listed = await answerLabelReply(deps, owner, "What what other payments are those ?", answersNothing);
    expect(listed?.text).toContain("2 payments are waiting for a label:\n1. GH₵");
    expect(listed?.text).toContain("2. GH₵31.50 to Amos Sekyi Sam · Mon 5 Oct");
    expect(listed?.text).toContain("First: ");
    expect(listed?.next?.counterparty).toBe("RUKAYA ISSIFU");

    const answered = await answerLabelReply(deps, owner, "food", answersCurrent({ kind: "category", category: "Food" }));
    expect(answered?.text).toContain("Last one: GH₵31.50 to Amos Sekyi Sam");
    expect(answered?.text).not.toContain("above");
  });

  it("files other waiting payments to a payee once it's learned", async () => {
    const { deps, bank, owner } = setup();
    const result = await ingestBankText(deps, owner, `${RUKAYA}\n${RUKAYA_AGAIN}`, { channel: "screenshot" });
    const done = await applyLabel(deps, owner, result.outcomes[0].message.id, { kind: "category", category: "Food" });
    expect(done.text).toContain("I've also filed 1 other payment to Rukaya Issifu the same way.");
    expect(await bank.listMessages("42", "needs_label")).toHaveLength(0);
  });
});

describe("telegram label buttons", () => {
  it("records the tapped category and edits the question", async () => {
    const bank = new MemoryBankStore();
    const { deps, store, telegram } = harness({ bank });
    const ingestDeps = { bank, ledger: store, now: deps.now(), createId: deps.createId };
    const held = (await ingestBankText(ingestDeps, profile(42), RUKAYA, { channel: "shortcut" })).outcomes[0].message;
    await runUpdate(
      {
        update_id: 900,
        callback_query: { id: "cb-label", from: { id: 42 }, data: `b:${held.id}:c0`, message: { message_id: 77, chat: { id: 100, type: "private" } } },
      },
      deps,
    );
    expect((await store.listTransactions("42")).some((item) => item.category === "Food" && item.amount === "18.50")).toBe(true);
    expect(telegram.edits.at(-1)?.text).toContain("✓ Filed GH₵18.50 under Food.");
  });

  it("reads a screenshot sent to the bot and replies with what it filed", async () => {
    const { deps, telegram } = harness({
      readPhoto: async () => ({ text: RUKAYA, kind: "bank_sms", engine: "claude" }),
      bankScreenshot: async (_owner, image) => `Read: ${image.text.slice(0, 20)}`,
    });
    await runUpdate(
      {
        update_id: 950,
        message: { message_id: 5, chat: { id: 100, type: "private" }, from: { id: 42 }, photo: [{ file_id: "small", width: 90 }, { file_id: "big", width: 1280 }] },
      },
      deps,
    );
    expect(telegram.sent.at(-1)?.text).toBe("Read: Payment made for GHS");
  });
});
