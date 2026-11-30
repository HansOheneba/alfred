import { describe, expect, it } from "vitest";

import type { InterpretedAction } from "@/lib/finance/schemas";
import { keepToStatedCurrency, statedCurrencies } from "@/lib/finance/stated-currency";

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

  it("fixes the amount in a question about it, and what a yes would save", () => {
    const asked: InterpretedAction = { type: "clarify", question: "Was the GH₵100.00 income, and where did it come from?", offer: [income("GHS") as unknown as Record<string, unknown>] };
    const fixed = keepToStatedCurrency(asked, ["Received 100"], "USD");
    expect(fixed).toMatchObject({ type: "clarify", question: "Was the US$100.00 income, and where did it come from?", offer: [{ transactions: [{ currency: "USD" }] }] });
  });

  it("fixes each of several actions and leaves investments in their own currency", () => {
    const several = { type: "several", actions: [
      { type: "invest_money", name: "Risevest", amount: "50.00", currency: "USD", direction: "in", date: null },
      income("GHS"),
    ] } as InterpretedAction;
    expect(keepToStatedCurrency(several, ["Put 50 in Risevest and got 100"], "GHS")).toEqual(several);
    expect(keepToStatedCurrency(several, ["Put 50 in Risevest and got 100"], "EUR")).toMatchObject({ actions: [{ currency: "USD" }, { transactions: [{ currency: "EUR" }] }] });
  });

  it("leaves actions without money alone", () => {
    const chat: InterpretedAction = { type: "chat", message: "Hello." };
    expect(keepToStatedCurrency(chat, ["hi"], "USD")).toEqual(chat);
  });
});
