import { describe, expect, it } from "vitest";

import { pairAutomationTransfers } from "@/lib/bank/automation-transfers";
import { applyLabel, ingestBankText, type IngestDeps } from "@/lib/bank/ingest";
import { findLookalike } from "@/lib/bank/lookalikes";
import { checkAlert, type ModelAlert } from "@/lib/bank/read-unknown";
import { MemoryBankStore } from "@/lib/bank/store";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { profile } from "./helpers";

type Text = { text: string; at?: string; alert?: Partial<ModelAlert> };

function setup() {
  const bank = new MemoryBankStore(), ledger = new MemoryFinanceStore(), owner = profile(42);
  let sequence = 0;
  const depsAt = (now: Date, alert?: Partial<ModelAlert>): IngestDeps => ({
    bank, ledger, now, createId: () => `7a1b2c3d-4444-4444-8444-${String(++sequence).padStart(12, "0")}`,
    readUnknown: async (text, options) => [alert ? checkAlert(text, { from_provider: true, moves_money: true, direction: "out", ...alert }, options) : null].filter((item) => item !== null),
  });
  const send = async ({ text, at = "16:11:10", alert }: Text) => {
    const now = new Date(`2027-01-01T${at}.000Z`), deps = depsAt(now, alert);
    const { outcomes } = await ingestBankText(deps, owner, text, { channel: "shortcut", receivedAt: now });
    const { released } = await pairAutomationTransfers(bank, "42", outcomes.map((item) => item.message.id));
    for (const id of released) await ledger.updateTransaction("42", id, { status: "deleted" });
    return { deps, id: outcomes[0]?.message.id, asks: Boolean(outcomes[0] && await findLookalike(bank, "42", outcomes[0].message.id)) };
  };
  const entries = async () => (await ledger.listTransactions("42")).filter((item) => item.status === "active").map((item) => `${item.amount} ${item.description}`);
  return { bank, ledger, owner, send, entries };
}

const momo = (amount: string, to: string, id: string, at?: string): Text => ({ at, text: `Payment for GHS${amount} to ${to} .Current Balance: GHS 900.00. Transaction Id: ${id}. Fee charged: GHS0.00,Tax Charged 0.` });
const debit = (amount: string, time = "16:11", balance = "500.00"): Text => ({ at: `${time}:10`, text: `GHS ${amount} has been debited to your account ending 4821 as of 01 Jan 2027 ${time}. Your available balance is ${balance} Credit transactions may not yet have cleared` });
const sent = (amount: string, name: string, time = "16:11"): Text => ({ at: `${time}:20`, text: `Dear Customer, Transfer of GHS${amount} from your account ending 4821 to 233241234567 ${name} on 01/01/27 ${time} was successful. WALLET TxnID 17917435599999` });
const arrived: Text = { at: "16:03:30", text: "Payment received for GHS 3000.00 from Credit.Inv Current Balance: GHS 3,140.00 . Available Balance: GHS 3,140.00. Reference: wallet. Transaction ID: 92300000001." };
const power = (at?: string): Text => ({ at, text: "Dear customer, GHS 120.00 received for meter 001122. Thank you.", alert: { amount: "120.00", bank: "ECG" } });
const pizza = (at?: string): Text => ({ at, text: "Your order is confirmed. You paid GHS 85.00. Enjoy!", alert: { amount: "85.00", bank: "Pizza Inn" } });

describe("a shop's receipt beside the text from the account that paid", () => {
  const paid = momo("120.00", "ECG PREPAID", "81234567890");
  it.each([["receipt last", [paid, power("16:11:40")]], ["receipt first", [power("16:10:50"), paid]], ["receipt hours late", [paid, power("19:40:00")]]])("counts a MoMo payment once: %s", async (_, texts) => {
    const { send, entries } = setup();
    for (const text of texts) expect((await send(text)).asks).toBe(false);
    expect(await entries()).toEqual(["120.00 Electricity"]);
  });

  it.each([["receipt last", [debit("85.00"), pizza("16:12:10")]], ["receipt first", [pizza("16:10:40"), debit("85.00")]]])("counts a bank debit once and names it after the shop: %s", async (_, texts) => {
    const { send, entries } = setup();
    for (const text of texts) await send(text);
    expect(await entries()).toEqual(["85.00 Payment to Pizza Inn"]);
  });

  it("still joins the bank's own second text after a receipt named the debit", async () => {
    const { send, entries } = setup();
    for (const text of [debit("85.00"), pizza("16:11:30"), sent("85", "KOFI MENSAH")]) await send(text);
    expect(await entries()).toHaveLength(1);
  });

  it("keeps the category already given to the receipt", async () => {
    const { owner, ledger, send, entries } = setup();
    const receipt = await send(pizza("16:10:40"));
    await applyLabel(receipt.deps, owner, receipt.id, { kind: "category", category: "Food" });
    await send(debit("85.00"));
    expect(await entries()).toHaveLength(1);
    expect((await ledger.listTransactions("42")).filter((item) => item.status === "active")).toMatchObject([{ category: "Food", paymentMethod: "Absa" }]);
  });

  it("asks when the names don't agree, instead of guessing", async () => {
    const { send, entries } = setup();
    await send(momo("85.00", "HUBTEL LTD", "81234567891"));
    expect((await send(pizza("16:12:10"))).asks).toBe(true);
    expect(await entries()).toHaveLength(2);
  });

  it("keeps two payments to the same shop, each with its receipt, as two", async () => {
    const { send, entries } = setup();
    for (const text of [paid, power("16:11:40"), momo("120.00", "ECG PREPAID", "81234567899", "18:30:00"), { ...power("18:30:30"), text: "Dear customer, GHS 120.00 received for meter 001122. Ref 2. Thank you." }]) await send(text);
    expect(await entries()).toEqual(["120.00 Electricity", "120.00 Electricity"]);
  });
});

describe("one account's second text about the same payment", () => {
  it("joins two differently worded texts that leave the same balance", async () => {
    const { send, entries } = setup();
    await send({ text: "Debit Alert GHS 60.00 KOFI SHOP Bal GHS 200.00", alert: { amount: "60.00", bank: "Ecobank", counterparty: "KOFI SHOP", balance: "200.00" } });
    await send({ at: "16:11:42", text: "You sent GHS 60.00 via Ecobank Mobile. Balance GHS 200.00", alert: { amount: "60.00", bank: "Ecobank", counterparty: "Ecobank Mobile", balance: "200.00" } });
    expect(await entries()).toEqual(["60.00 Payment to Kofi Shop"]);
  });

  it("keeps two payments apart when the balance moved between them", async () => {
    const { send, entries } = setup();
    await send({ text: "Debit Alert GHS 60.00 KOFI SHOP Bal GHS 200.00", alert: { amount: "60.00", bank: "Ecobank", counterparty: "KOFI SHOP", balance: "200.00" } });
    expect((await send({ at: "16:11:42", text: "Debit Alert GHS 60.00 AMA SHOP Bal GHS 140.00", alert: { amount: "60.00", bank: "Ecobank", counterparty: "AMA SHOP", balance: "140.00" } })).asks).toBe(false);
    expect(await entries()).toHaveLength(2);
  });

  it("joins a second text that comes up to 15 minutes late to a transfer", async () => {
    const { bank, send, entries } = setup();
    for (const text of [debit("3,000.00", "16:03"), arrived, sent("3000", "ADWOA BOATENG", "16:11")]) await send(text);
    expect(bank.messages.filter((item) => item.status === "transfer").map((item) => `${item.source} ${item.direction}`)).toEqual(["absa out", "momo in"]);
    expect(await entries()).toEqual([]);
  });

  it("keeps two real MoMo payments of the same amount as two", async () => {
    const { send, entries } = setup();
    await send(momo("50.00", "KOFI SHOP", "81234567893"));
    await send(momo("50.00", "KOFI SHOP", "81234567894", "16:11:50"));
    expect(await entries()).toHaveLength(2);
  });
});
