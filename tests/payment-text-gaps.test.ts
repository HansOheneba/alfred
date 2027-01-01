import { describe, expect, it, vi } from "vitest";

import { ingestBankText, type IngestDeps } from "@/lib/bank/ingest";
import { createUnknownTextReader } from "@/lib/bank/read-unknown";
import { MemoryBankStore } from "@/lib/bank/store";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { profile } from "./helpers";

const now = new Date("2027-01-01T16:12:00.000Z");
const ai = { apiKey: "k", model: "m", strongModel: "s" };

function setup() {
  const bank = new MemoryBankStore(), ledger = new MemoryFinanceStore(), readUnknown = vi.fn(async () => []);
  let sequence = 0;
  const deps: IngestDeps = { bank, ledger, now, readUnknown, createId: () => `7a1b2c3d-5555-4555-8555-${String(++sequence).padStart(12, "0")}` };
  const send = (text: string) => ingestBankText(deps, profile(42), text, { channel: "shortcut", receivedAt: now });
  const entries = async () => (await ledger.listTransactions("42")).filter((item) => item.status === "active").map((item) => `${item.type} ${item.amount} ${item.category}`);
  return { readUnknown, send, entries };
}

const debit = (amount: string, balance: string) => `GHS ${amount} has been debited to your account ending 4821 as of 01 Jan 2027 16:10. Your available balance is ${balance} Credit transactions may not yet have cleared`;

describe("MoMo cash out and cash in", () => {
  const out = "Cash Out made for GHS1,200.00 to KOFI MENSAH ADDO. Current Balance: GHS800.00 Financial Transaction Id: 81234567001. Cash-out fee is charged automatically from your MTN MoMo wallet. Please do not pay any fees to the Agent. Thank you for using MTN MobileMoney. Fee charged: GHS12.00.";
  const into = "Cash In received for GHS 200.00 from AMA STORES. Current Balance GHS 1,000.00 Available Balance GHS 1,000.00. Transaction ID: 81234567003. Fee charged: GHS 0. Cash in (Deposit) is a free transaction on MTN Mobile Money. Please do not pay any fees for it.";

  it("saves both without AI, with the fee", async () => {
    const { readUnknown, send, entries } = setup();
    const taken = await send(out), added = await send(into);
    expect(taken.outcomes[0].message).toMatchObject({ source: "momo", direction: "out", amount: "1200.00", fee: "12.00", balance: "800.00", externalId: "81234567001", counterparty: "KOFI MENSAH ADDO", readBy: "rules" });
    expect(added.outcomes[0].message).toMatchObject({ source: "momo", direction: "in", amount: "200.00", fee: "0.00", balance: "1000.00", counterparty: "AMA STORES" });
    expect(await entries()).toEqual(["expense 12.00 Fees", "expense 1200.00 Money out", "income 200.00 Money in"]);
    expect(readUnknown).not.toHaveBeenCalled();
  });
});

describe("a bank's charge beside a large payment", () => {
  it.each([["charge last", [debit("3,000.00", "9,636.31"), debit("20.00", "9,616.31")]], ["charge first", [debit("20.00", "9,636.31"), debit("3,000.00", "9,616.31")]]])("files GHS 20 on GHS 3,000 under Fees: %s", async (_, texts) => {
    const { send, entries } = setup();
    for (const text of texts) await send(text);
    expect((await entries()).sort()).toEqual(["expense 20.00 Fees", "expense 3000.00 Money out"]);
  });

  it("doesn't call a real GHS 20 payment a fee", async () => {
    const { send, entries } = setup();
    await send(debit("400.00", "600.00"));
    await send(debit("20.00", "580.00"));
    expect((await entries()).sort()).toEqual(["expense 20.00 Money out", "expense 400.00 Money out"]);
  });
});

describe("a text that needs AI while AI is down", () => {
  const text = "Ecobank: GHS 50.00 debited. Bal GHS 200.00", options = { sender: null, now, ownerId: "42" };
  const answering = (status: number, body: unknown) => vi.fn(async () => Response.json(body, { status })) as unknown as typeof fetch;

  it("fails, so the phone keeps the text and sends it again", async () => {
    await expect(createUnknownTextReader(ai, answering(401, { type: "error", error: { type: "authentication_error", message: "no" } }))(text, options)).rejects.toMatchObject({ name: "AiError" });
  });
});
