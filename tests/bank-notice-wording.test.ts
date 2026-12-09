import { logOvernight } from "@/lib/bank/holds";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/connection", () => ({ query: vi.fn(async () => [{ chat_id: "100" }]) }));

import type { SupabaseSettings } from "@/lib/config";
import { ingestBankText } from "@/lib/bank/ingest";
import { announceOutcomes, backlogLine, morningLine } from "@/lib/bank/notify";
import { classifyPayee } from "@/lib/bank/payees";
import { checkAlert, type UnknownTextReader } from "@/lib/bank/read-unknown";
import { MemoryBankStore } from "@/lib/bank/store";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { profile } from "./helpers";

const paid = (name: string, amount: string, id: string, fee = "0.00") =>
  `Payment made for GHS ${amount} to ${name} Current Balance: GHS 900.00 . Available Balance: GHS 900.00. Reference: . Transaction ID: ${id}. Fee charged: GHS${fee} Tax charged: 0.`;
const CARD_TOP_UP = "Dear HANS OHENEBA ADUSE OPOKU. Your Prepaid Card has been credited with an amount of : 70 GHS. Your balance is 92.52 GHS. Please call 0800422422 for assistance";

function setup() {
  const bank = new MemoryBankStore();
  let sequence = 0;
  const deps = {
    bank,
    ledger: new MemoryFinanceStore(),
    now: new Date("2026-11-30T12:00:00.000Z"),
    createId: () => `7a1b2c3d-4444-4444-8444-${String(++sequence).padStart(12, "0")}`,
  };
  const sent: string[] = [];
  const telegram = { sendMessage: vi.fn(async (_chat: number, text: string) => void sent.push(text)), answerCallbackQuery: vi.fn(), editMessage: vi.fn() };
  const owner = profile(42, { preferredName: "Hans" });
  const delivery = { settings: {} as SupabaseSettings, bank, telegram: telegram as never, messages: null, profile: owner, now: deps.now };
  return { deps, owner, delivery, sent };
}

describe("payment notices", () => {
  it("asks about the payment that just came in, not the oldest one again, without fee lines or the how-to tip", async () => {
    const { deps, owner, delivery, sent } = setup();
    await ingestBankText(deps, owner, paid("AMA SERWAA OWUSU", "40.00", "93000000001"), { channel: "mac" });
    const fresh = await ingestBankText(deps, owner, paid("KOFI BOATENG", "25.00", "93000000002", "0.25"), { channel: "mac" });
    await announceOutcomes(delivery, fresh.outcomes);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("Kofi Boateng");
    expect(sent[0]).not.toContain("Ama Serwaa Owusu");
    expect(sent[0]).not.toMatch(/in fees went under Fees|in your own words|First of/);
    expect(sent[0]).toContain("One older payment is still waiting too");
  });

  it("files a prepaid card top-up as the person's own money without asking", async () => {
    const { deps, owner } = setup();
    const result = await ingestBankText(deps, owner, CARD_TOP_UP, { channel: "mac" });
    expect(result.outcomes.map((item) => item.outcome)).toEqual(["transfer"]);
  });

  it("knows pizza places, AI subscriptions and parking", () => {
    expect(classifyPayee("HIGH STREET PIZZA KING")).toMatchObject({ kind: "merchant", category: "Food" });
    expect(classifyPayee("DeepSeek HONG KONG HK")).toMatchObject({ kind: "merchant", category: "Subscriptions" });
    expect(classifyPayee("GOOGLE *Google One g.co/helppay#US")).toMatchObject({ kind: "merchant", category: "Subscriptions" });
    expect(classifyPayee("PRO-PARK GHANA LIMITED T2 - C3")).toMatchObject({ kind: "merchant", category: "Transport", label: "Parking" });
  });

  it("greets by name in the morning and keeps the backlog note short", () => {
    expect(morningLine("Hans", 12)).toMatch(/^Morning, Hans\. 12 payments are waiting/);
    expect(morningLine("", 1)).toBe("Morning. One payment is waiting for you to say what it was:");
    expect(backlogLine(0)).toBeNull();
    expect(backlogLine(46)).toBe("46 older ones are still waiting too, whenever you have a minute.");
  });
});

describe("bill-pay purchases texted by MoMo and the shop", () => {
  const momo = "Payment made for GHS 257.00 to Bills.INV  Current Balance: GHS 500.00 . Available Balance: GHS 500.00. Reference: . Transaction ID: 93400000001. Fee charged: GHS0.00 Tax charged: 0.";
  const receipt = "Thank you for shopping at Oraimo. GHS 257.00 paid. Ref OR12345";
  const readUnknown: UnknownTextReader = async (text, opts) => {
    if (!/oraimo/i.test(text)) return [];
    const reading = checkAlert(text, { moves_money: true, direction: "out", amount: "257.00", fee: null, balance: null, counterparty: null, transaction_id: "OR12345", on_hold: false, bank: "Oraimo" }, opts);
    return reading ? [reading] : [];
  };

  async function both(order: "momo-first" | "shop-first") {
    const { deps, owner } = setup();
    const withReader = { ...deps, readUnknown };
    const at = new Date("2026-11-24T08:53:00.000Z");
    const texts = order === "momo-first" ? [[momo, "MobileMoney"], [receipt, "Oraimo"]] : [[receipt, "Oraimo"], [momo, "MobileMoney"]];
    deps.bank.now = () => at;
    for (const [text, sender] of texts) await ingestBankText(withReader, owner, text, { channel: "shortcut", sender, receivedAt: at });
    return { deps, owner };
  }

  it.each(["momo-first", "shop-first"] as const)("waits for a reason under the shop's name, then at midnight counts it once under what the shop sells (%s)", async (order) => {
    const { deps, owner } = await both(order);
    expect((await deps.bank.listMessages(owner.profileId, "needs_label")).map((item) => [item.amount, item.counterparty])).toEqual([["257.00", "Oraimo"]]);
    expect(await deps.ledger.listTransactions(owner.profileId)).toEqual([]);
    await logOvernight({ ...deps, now: new Date("2026-11-25T00:01:00.000Z") }, owner);
    expect((await deps.bank.listMessages(owner.profileId)).filter((item) => item.status === "needs_label")).toEqual([]);
    expect((await deps.ledger.listTransactions(owner.profileId)).filter((item) => item.status === "active")).toEqual([expect.objectContaining({ amount: "257.00", category: "Personal", description: "Phone accessories" })]);
  });
});
