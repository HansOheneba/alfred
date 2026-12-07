// Alfred learns the routes money moves along between someone's own accounts, and stops asking about one they keep saying No to.
import { describe, expect, it } from "vitest";

import { answerLookalike, findLookalike, transferQuestionFor } from "@/lib/bank/lookalikes";
import { automationTransferPairs, mightBeTransferSide } from "@/lib/bank/automation-transfers";
import { MemoryBankStore, type BankMessage } from "@/lib/bank/store";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { expense } from "./helpers";

const OWNER = "42";

async function logged(bank: MemoryBankStore, ledger: MemoryFinanceStore, side: { direction: "in" | "out"; source: string; counterparty: string; at: string; id: string; balance?: string; noId?: boolean }) {
  const message = (await bank.insertMessage({ ownerId: OWNER, source: side.source as BankMessage["source"], channel: "shortcut", externalId: side.noId ? null : side.id, direction: side.direction, kind: "payment", amount: "50.00", fee: "0.00", currency: "GHS",
    counterparty: side.counterparty, balance: side.balance ?? null, occurredAt: side.at, status: "recorded", raw: "Fictional alert", textHash: side.id }))!;
  const entry = await ledger.appendTransaction({ ...expense({ amount: "50.00", description: side.counterparty, category: side.direction === "in" ? "Money in" : "Money out", transactionDate: side.at.slice(0, 10), sourceUpdateId: `bank:${message.id}` }), type: side.direction === "in" ? "income" : "expense" });
  await bank.updateMessage(OWNER, message.id, { transactionId: entry.transactionId });
  return message;
}

/** Absa to MoMo hours apart: nothing in the texts proves they go together, so Alfred asks. */
async function absaThenMomo(bank: MemoryBankStore, ledger: MemoryFinanceStore, day: number) {
  const out = await logged(bank, ledger, { direction: "out", source: "absa", counterparty: "KOFI EXAMPLE", at: `2026-12-0${day}T09:00:00.000Z`, id: `a${day}` });
  const into = await logged(bank, ledger, { direction: "in", source: "momo", counterparty: "KOFI EXAMPLE", at: `2026-12-0${day}T11:00:00.000Z`, id: `m${day}` });
  return { out, into };
}

describe("transfer routes", () => {
  it("doesn't ask whether a withdrawal repeats an earlier one when the balances differ", async () => {
    const bank = new MemoryBankStore(), ledger = new MemoryFinanceStore();
    await logged(bank, ledger, { direction: "out", source: "hubtel", counterparty: "", at: "2026-12-06T08:24:00.000Z", id: "h1", noId: true, balance: "6731.65" });
    const later = await logged(bank, ledger, { direction: "out", source: "hubtel", counterparty: "", at: "2026-12-06T15:49:00.000Z", id: "h2", noId: true, balance: "6730.65" });
    expect(await findLookalike(bank, OWNER, later.id)).toBeNull();
  });


  it("learns a route from Yes, I moved it", async () => {
    const bank = new MemoryBankStore(), ledger = new MemoryFinanceStore();
    const { out, into } = await absaThenMomo(bank, ledger, 4);
    expect((await transferQuestionFor(bank, OWNER, into.id, "Africa/Accra"))?.text).toBe("Did you move GH₵50.00 from Absa to your MoMo?");
    expect(await answerLookalike(bank, ledger, OWNER, into.id, out.id)).toMatchObject({ changed: true });
    expect(await bank.routes(OWNER)).toEqual([{ from: "absa", to: "momo", known: true, declines: 0 }]);
  });

  it("stops asking about a route after the second No", async () => {
    const bank = new MemoryBankStore(), ledger = new MemoryFinanceStore();
    for (const day of [4, 5]) {
      const { into } = await absaThenMomo(bank, ledger, day);
      expect(await answerLookalike(bank, ledger, OWNER, into.id, null)).toEqual({ text: "Okay, they stay as two separate payments.", changed: false });
    }
    const { into } = await absaThenMomo(bank, ledger, 6);
    expect(await findLookalike(bank, OWNER, into.id)).toBeNull();
  });

  it("joins two sides of a known route close in time with no other proof, and holds a side of it", () => {
    const side = (direction: "in" | "out", source: string, minute: number) => ({ id: `${source}-${minute}`, ownerId: OWNER, source, channel: "shortcut", externalId: null, direction, kind: "payment", amount: "50.00", fee: "0.00", currency: "GHS",
      counterparty: "KOFI EXAMPLE", balance: null, occurredAt: `2026-12-04T09:0${minute}:00.000Z`, status: "needs_label", transactionId: null, feeTransactionId: null, askedAt: null, raw: "", readBy: "rules" }) as BankMessage;
    const out = side("out", "absa", 0), into = side("in", "momo", 1);
    expect(automationTransferPairs([into], [out, into], [])).toEqual([]);
    expect(automationTransferPairs([into], [out, into], [], new Set(), new Set(["absa>momo"]))).toHaveLength(1);
    const known = [{ from: "absa", to: "momo", known: true, declines: 0 }];
    expect([mightBeTransferSide(out, []), mightBeTransferSide(out, known), mightBeTransferSide(into, known)]).toEqual([false, true, true]);
  });
});
