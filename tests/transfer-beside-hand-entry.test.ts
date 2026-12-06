// A transfer between your own money stays one transfer, even when you told Alfred about the same amount the day before.
import { describe, expect, it } from "vitest";

import { pairAutomationTransfers } from "@/lib/bank/automation-transfers";
import { ingestBankText, type IngestDeps } from "@/lib/bank/ingest";
import { MemoryBankStore } from "@/lib/bank/store";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { expense, profile } from "./helpers";

const OUT = "GHS 1.00 was withdrawn from your Hubtel wallet. Available balance: GHS 99.00. Fee charged: GHS 0.00. Transaction ID: 88123456.";
const IN = "Payment received for GHS 1.00 from Credit.Inv Current Balance: GHS 100.00 . Available Balance: GHS 100.00. Reference: wallet. Transaction ID: 92300000001.";

async function run(order: string[]) {
  const bank = new MemoryBankStore();
  const ledger = new MemoryFinanceStore();
  let sequence = 0;
  const deps: IngestDeps = { bank, ledger, now: new Date("2026-12-06T07:16:00.000Z"), createId: () => `7a1b2c3d-1111-4111-8111-${String(++sequence).padStart(12, "0")}` };
  const owner = profile(42);
  // A refund told to Alfred by hand the morning before.
  await ledger.appendTransaction({ ...expense({ createdAt: "2026-12-05T06:25:00.000Z", transactionDate: "2026-12-05", amount: "1.00", description: "Refund", category: "Refund" }), type: "income", transactionId: "3f2a1c4e-9999-4999-8999-999999999999", sourceUpdateId: "update:1:0" });
  const ids: string[] = [];
  for (const text of order) {
    const result = await ingestBankText(deps, owner, text, { channel: "shortcut" });
    ids.push(...result.outcomes.map((item) => item.message.id));
    await pairAutomationTransfers(bank, "42", ids);
  }
  return { bank, ledger };
}

describe("a Hubtel to MoMo transfer beside a refund told the day before", () => {
  it.each([["Hubtel first", [OUT, IN]], ["MoMo first", [IN, OUT]]])("is one transfer, and the refund stays its own entry: %s", async (_, order) => {
    const { bank, ledger } = await run(order);
    expect(bank.messages.map((message) => [message.source, message.kind, message.status])).toEqual(expect.arrayContaining([["hubtel", "transfer_own", "transfer"], ["momo", "transfer_own", "transfer"]]));
    const active = (await ledger.listTransactions("42")).filter((item) => item.status === "active");
    expect(active.map((item) => item.description)).toEqual(["Refund"]);
  });
});

describe("asking whether two texts are one transfer", () => {
  it("answers a yes-or-no question with Yes, one transfer and No, two payments", async () => {
    const { lookalikeQuestion } = await import("@/lib/bank/lookalikes");
    const side = (direction: "in" | "out", id: string, source: string) => ({ id, ownerId: "42", source, channel: "shortcut", externalId: null, direction, kind: "payment", amount: "1.00", fee: "0.00", currency: "GHS",
      counterparty: direction === "in" ? "Credit.Inv" : "Hubtel wallet", balance: null, occurredAt: "2026-12-06T07:15:47.000Z", status: "recorded", raw: "", textHash: id, transactionId: null }) as unknown as Parameters<typeof lookalikeQuestion>[0]["late"];
    const late = side("out", "7f00c0a5-ff8c-40b3-a5b7-ea1a9b511439", "hubtel"), earlier = side("in", "f544ed9c-6896-459d-9873-7faf068e6db0", "momo");
    const question = lookalikeQuestion({ late, earlier: [earlier] }, "Africa/Accra");
    expect(question.text).toMatch(/^Is this the other side of the GH₵1\.00 into MoMo/);
    expect(question.buttons.flat().map((button) => button.text)).toEqual(["Yes, one transfer", "No, two payments"]);
  });
});

describe("saying yes to one transfer", () => {
  it("unlinks a side tied to a hand-told entry without deleting that entry", async () => {
    const { answerLookalike } = await import("@/lib/bank/lookalikes");
    const bank = new MemoryBankStore(), ledger = new MemoryFinanceStore();
    await ledger.appendTransaction({ ...expense({ createdAt: "2026-12-05T06:25:00.000Z", transactionDate: "2026-12-05", amount: "1.00", description: "Refund", category: "Refund" }), type: "income", transactionId: "3f2a1c4e-9999-4999-8999-999999999999", sourceUpdateId: "update:1:0" });
    const insert = (direction: "in" | "out", source: string, minute: number) => bank.insertMessage({ ownerId: "42", source, channel: "shortcut", externalId: null, direction, kind: "payment", amount: "1.00", fee: "0.00", currency: "GHS",
      counterparty: direction === "in" ? "Credit.Inv" : "Hubtel wallet", balance: null, occurredAt: `2026-12-06T07:${minute}:00.000Z`, status: "recorded", raw: "Fictional alert", textHash: `${source}-${minute}` });
    const momo = (await insert("in", "momo", 15))!, hubtel = (await insert("out", "hubtel", 16))!;
    await bank.updateMessage("42", momo.id, { status: "matched", transactionId: "3f2a1c4e-9999-4999-8999-999999999999" });
    const spent = await ledger.appendTransaction(expense({ amount: "1.00", description: "Out of Hubtel", category: "Money out", transactionDate: "2026-12-06", sourceUpdateId: `bank:${hubtel.id}` }));
    await bank.updateMessage("42", hubtel.id, { transactionId: spent.transactionId });
    const reply = await answerLookalike(bank, ledger, "42", hubtel.id, momo.id);
    expect(reply.text).toMatch(/Transfer between your accounts/);
    const rows = await ledger.listTransactions("42");
    expect(rows.find((row) => row.description === "Refund")?.status).toBe("active");
    expect(rows.find((row) => row.description === "Out of Hubtel")?.status).toBe("deleted");
  });
});
