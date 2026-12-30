import { describe, expect, it } from "vitest";

import type { InterpretedAction } from "@/lib/finance/schemas";
import { keepToStatedCurrency, statedCurrencies, wordsForCurrency } from "@/lib/finance/stated-currency";

const income = (currency: string): InterpretedAction => ({
  type: "create_transaction",
  explicit: true,
  transactions: [{ transaction_type: "income", amount: "100.00", currency, category: "Gift", description: "Gift", date: null, payment_method: null, notes: null }],
});

describe("the currency someone named", () => {
  it("reads codes, symbols and words, not ordinary three-letter words", () => {
    expect([...statedCurrencies(["paid 20 USD for the cab"])]).toEqual(["USD"]);
    expect([...statedCurrencies(["got GH₵50"])]).toEqual(["GHS"]);
    expect([...statedCurrencies(["30 cedis for lunch"])]).toEqual(["GHS"]);
    expect([...statedCurrencies(["ten euros"])]).toEqual(["EUR"]);
    expect([...statedCurrencies(["Received 100", "for the car and all"])]).toEqual([]);
  });
});

describe("keeping money in their own currency", () => {
  it("puts an unnamed currency back to theirs", () => {
    expect(keepToStatedCurrency(income("GHS"), ["Received 100"], "USD")).toEqual(income("USD"));
  });

  it("keeps a currency they named", () => {
    expect(keepToStatedCurrency(income("GHS"), ["Received 100 cedis"], "USD")).toEqual(income("GHS"));
    expect(keepToStatedCurrency(income("EUR"), ["it was in euros", "Received 100"], "USD")).toEqual(income("EUR"));
  });

  it("reads a bare $ as US dollars, unless their own money is a dollar too", () => {
    expect(keepToStatedCurrency(income("USD"), ["Yesterday I paid $20 for starlink"], "GHS")).toEqual(income("USD"));
    expect(keepToStatedCurrency(income("USD"), ["Paid $20 for lunch"], "CAD")).toEqual(income("CAD"));
    expect(keepToStatedCurrency(income("USD"), ["Paid 20 for lunch"], "GHS")).toEqual(income("GHS"));
  });

  it("fixes the amount in a question about it, and what a yes would save", () => {
    const asked: InterpretedAction = { type: "clarify", question: "Was the GH₵100.00 income, and where did it come from?", offer: [income("GHS") as unknown as Record<string, unknown>] };
    const fixed = keepToStatedCurrency(asked, ["Received 100"], "USD");
    expect(fixed).toMatchObject({ type: "clarify", question: "Was the US$100.00 income, and where did it come from?", offer: [{ transactions: [{ currency: "USD" }] }] });
  });

  it("fixes each of several actions", () => {
    const several = { type: "several", actions: [income("GHS"), income("GHS")] } as InterpretedAction;
    expect(keepToStatedCurrency(several, ["Got 100 and then 100 more"], "GHS")).toEqual(several);
    expect(keepToStatedCurrency(several, ["Got 100 and then 100 more"], "EUR")).toMatchObject({ actions: [{ transactions: [{ currency: "EUR" }] }, { transactions: [{ currency: "EUR" }] }] });
  });

  it("leaves actions without money alone", () => {
    const chat: InterpretedAction = { type: "chat", message: "Hello." };
    expect(keepToStatedCurrency(chat, ["hi"], "USD")).toEqual(chat);
  });
});

describe("which of their messages decide the currency", () => {
  const now = new Date("2026-11-30T21:04:00Z");
  const said = (body: string, minutesAgo: number) => ({ role: "user", body, createdAt: new Date(now.getTime() - minutesAgo * 60_000).toISOString() });

  it("carries a currency from a message they just sent", () => {
    const words = wordsForCurrency("and 20 for transport", [said("50 cedis for lunch", 2)], now);
    expect(keepToStatedCurrency(income("GHS"), words, "USD")).toEqual(income("GHS"));
  });

  it("doesn't carry one from hours ago, so a bare amount is in their own currency", () => {
    const history = [said("Got a GH₵100 gift", 140), { role: "assistant", body: "Recorded GH₵100.00.", createdAt: now.toISOString() }, said("what have i spent or received today", 138)];
    const words = wordsForCurrency("Received 9.3k", history, now);
    expect(words).toEqual(["Received 9.3k"]);
    expect(keepToStatedCurrency(income("GHS"), words, "USD")).toEqual(income("USD"));
  });

  it("reads only their own last two messages", () => {
    const history = [said("30 cedis", 3), said("ok", 2), said("thanks", 1), { role: "assistant", body: "GH₵ again", createdAt: now.toISOString() }];
    expect(wordsForCurrency("Received 100", history, now)).toEqual(["Received 100", "ok", "thanks"]);
  });
});
