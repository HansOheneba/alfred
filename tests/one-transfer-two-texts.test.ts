import { describe, expect, it } from "vitest";

import { pairAutomationTransfers } from "@/lib/bank/automation-transfers";
import { applyLabel, ingestBankText, type IngestDeps, type Label } from "@/lib/bank/ingest";
import { MemoryBankStore } from "@/lib/bank/store";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { expense, profile } from "./helpers";

const debit = (balance: string, time = "16:11") =>
  `GHS 3,000.00 has been debited to your account ending 4821 as of 01 Jan 2027 ${time}. Your available balance is ${balance} Credit transactions may not yet have cleared`;
const sent = (reference: string, name = "ADWOA BOATENG", time = "16:10") =>
  `Dear Customer, Transfer of GHS3000 from your account ending 4821 to 233241234567 ${name} on 01/01/27 ${time} was successful. WALLET TxnID ${reference}`;
const arrived = (reference: string, balance: string) =>
  `Payment received for GHS 3000.00 from Credit.Inv Current Balance: GHS ${balance} . Available Balance: GHS ${balance}. Reference: wallet. Transaction ID: ${reference}.`;

const DEBIT = debit("5,210.40"), SENT = sent("17917435599999"), ARRIVED = arrived("92300000001", "3,140.00");
const DEBIT_2 = debit("2,210.40", "16:12"), SENT_2 = sent("17917435600001", "ADWOA BOATENG", "16:12"), ARRIVED_2 = arrived("92300000002", "6,140.00");

function setup(ownNames: string[] = []) {
  const bank = new MemoryBankStore(), ledger = new MemoryFinanceStore();
  let sequence = 0;
  const deps: IngestDeps = { bank, ledger, now: new Date("2027-01-01T16:11:30.000Z"), createId: () => `7a1b2c3d-3333-4333-8333-${String(++sequence).padStart(12, "0")}` };
  const owner = profile(42);
  const send = async (text: string) => {
    for (const name of ownNames) await bank.addAccountName("42", name);
    const result = await ingestBankText(deps, owner, text, { channel: "shortcut" });
    const { released } = await pairAutomationTransfers(bank, "42", result.outcomes.map((item) => item.message.id));
    for (const id of released) await ledger.updateTransaction("42", id, { status: "deleted" });
    return result;
  };
  const entries = async () => (await ledger.listTransactions("42")).filter((item) => item.status === "active");
  const moved = (direction: "in" | "out") => bank.messages.filter((item) => item.direction === direction && item.status === "transfer").length;
  return { bank, ledger, deps, owner, send, entries, moved };
}

function orders<T>(items: T[]): T[][] {
  return items.length < 2 ? [items] : items.flatMap((item, index) => orders(items.filter((_, other) => other !== index)).map((rest) => [item, ...rest]));
}
const LABELS = new Map([[DEBIT, "debit"], [SENT, "sent"], [ARRIVED, "arrived"], [DEBIT_2, "debit 2"], [SENT_2, "sent 2"], [ARRIVED_2, "arrived 2"]]);
const named = (texts: string[]) => texts.map((text) => LABELS.get(text)).join(", ");

describe("one transfer the bank texts about twice", () => {
  for (const [who, names] of [["a name Alfred doesn't know", []], ["the owner's own name", ["Adwoa Boateng"]]] as const) {
    it.each(orders([DEBIT, SENT, ARRIVED]).map((texts) => [named(texts), texts] as const))(`is saved once, sent to ${who}: %s`, async (_, texts) => {
      const { send, entries, moved } = setup([...names]);
      for (const text of texts) await send(text);
      expect([moved("out"), moved("in")]).toEqual([1, 1]);
      expect(await entries()).toEqual([]);
    });
  }

  it.each(orders([DEBIT, SENT, DEBIT_2, SENT_2]).map((texts) => [named(texts), texts] as const))("keeps two real payments of the same amount as two: %s", async (_, texts) => {
    const { send, entries } = setup();
    for (const text of texts) await send(text);
    expect((await entries()).map((item) => item.amount)).toEqual(["3000.00", "3000.00"]);
  });
});

describe("the second text about a payment that is already settled", () => {
  const settled: [string, Label][] = [
    ["moved between accounts", { kind: "transfer" }],
    ["given a category", { kind: "category", category: "People" }],
    ["money handled for someone else", { kind: "pass_through" }],
  ];
  it.each(settled)("adds nothing when the first was %s", async (_, label) => {
    const { bank, deps, owner, send, entries } = setup();
    const first = await send(DEBIT);
    expect((await applyLabel(deps, owner, first.outcomes[0].message.id, label)).ok).toBe(true);
    const before = await entries();
    const second = await send(SENT);
    expect(second.outcomes[0].outcome).toBe("matched");
    expect(await entries()).toEqual(before);
    expect(await bank.listMessages("42", "needs_label")).toEqual([]);
  });

  it("adds nothing when the first matched something typed in by hand", async () => {
    const { ledger, send, entries } = setup();
    await ledger.appendTransaction(expense({ createdAt: "2027-01-01T16:05:00.000Z", transactionDate: "2027-01-01", amount: "3000.00", description: "Rent", category: "Home", sourceUpdateId: "update:1:0" }));
    await send(DEBIT);
    await send(SENT);
    expect((await entries()).map((item) => item.description)).toEqual(["Rent"]);
  });
});
