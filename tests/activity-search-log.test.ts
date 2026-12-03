import { describe, expect, it } from "vitest";

import { logLabel, searchPayment, searchPaymentAction } from "@/lib/finance/search-payment";

describe("a payment typed into Activity search", () => {
  it("reads spends and money in with chat's rules", () => {
    expect(searchPayment("50 on bolt", "PLN")).toEqual({ type: "expense", item: "Bolt", amount: "50.00", currency: "PLN", category: "Transport" });
    expect(searchPayment("lunch 12.50", "PLN")).toMatchObject({ type: "expense", item: "Lunch", amount: "12.50", category: "Food" });
    expect(searchPayment("got paid 3000", "PLN")).toEqual({ type: "income", item: "Salary", amount: "3000.00", currency: "PLN", category: "Salary" });
    expect(searchPayment("3,000 salary", "USD")).toMatchObject({ type: "income", amount: "3000.00", currency: "USD" });
  });

  it("words the log option from what it read", () => {
    expect(logLabel(searchPayment("50 on bolt", "PLN")!)).toBe("Log 50 on Bolt");
    expect(logLabel(searchPayment("lunch 12.50", "PLN")!)).toBe("Log 12.50 on Lunch");
    expect(logLabel(searchPayment("got paid 3000", "PLN")!)).toBe("Log 3,000 income");
  });

  it("stays a search when it isn't sure", () => {
    for (const text of ["bolt", "50", "lunch", "where did 50 go", "50 on qwzx", "how much on bolt", "got paid", "50 bolt and 20 lunch"]) {
      expect(searchPayment(text, "PLN"), text).toBeNull();
    }
  });

  it("asks for the same save chat would make", () => {
    const action = searchPaymentAction(searchPayment("50 on bolt", "PLN")!, "2026-12-03");
    expect(action).toMatchObject({ type: "create_transaction", explicit: true });
    expect(action?.transactions[0]).toMatchObject({ transaction_type: "expense", amount: "50.00", currency: "PLN", category: "Transport", description: "Bolt", date: null });
  });

  it("saves a spend on the day said after its name, which isn't part of the name", () => {
    const payment = searchPayment("50 on bolt on Monday", "PLN")!;
    expect(logLabel(payment)).toBe("Log 50 on Bolt");
    expect(searchPaymentAction(payment, "2026-12-03")?.transactions[0]).toMatchObject({ description: "Bolt", date: "2026-11-30" });
  });
});

describe("Activity search wording", async () => {
  const { askHref, loggedLine, matchCount, spokenMoney } = await import("@/app/activity/search-log");

  it("says no payments match instead of a zero count", () => {
    expect(matchCount(0)).toBe("No payments match");
    expect(matchCount(1)).toBe("1 payment");
    expect(matchCount(4)).toBe("4 payments");
  });

  it("asks Alfred with exactly what was typed", () => {
    expect(askHref("where did 50 go?")).toBe(`/chat?question=${encodeURIComponent("where did 50 go?")}`);
    expect(new URL(askHref("  50 on bolt "), "http://x").searchParams.get("question")).toBe("50 on bolt");
  });

  it("confirms in the person's currency", () => {
    expect(loggedLine({ amount: "50.00", currency: "PLN", category: "Transport" })).toBe("Logged 50 zł · Transport");
    expect(spokenMoney("12.50", "USD")).toBe("$12.50");
    expect(spokenMoney("3000.00", "GHS")).toBe("GH₵3,000");
  });
});
