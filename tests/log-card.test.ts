import { describe, expect, it } from "vitest";
import { readLogCard } from "@/lib/web/log-card";

describe("the Save this? card for one payment", () => {
  it("reads the amount, what it was, its category and its day", () => {
    expect(readLogCard("Save this?\nSpent: GH₵60.00 · Food · Dinner · 3 Dec 2026")).toEqual({
      question: "Save this?", kind: "spent", amount: "GH₵60.00", category: "Food", description: "Dinner", date: "2026-12-03",
    });
  });

  it("reads a card written before the buttons spoke for themselves", () => {
    expect(readLogCard("Save this?\nSpent: GH₵60.00 · Food · Dinner · 3 Dec 2026\n\nConfirm or cancel.")).toMatchObject({ amount: "GH₵60.00", description: "Dinner" });
  });

  it("leaves the description out when the payment is named after its category", () => {
    expect(readLogCard("Save this?\nMoney in: GH₵500.00 · Salary · 11 Oct 2026")).toMatchObject({ kind: "in", category: "Salary", description: null, date: "2026-10-11" });
  });

  it("keeps the question above it and reads money put aside", () => {
    expect(readLogCard("That's far more than you usually record. Is the amount right?\nPut aside: GH₵40.00 · Savings · Emergency fund · 1 Dec 2026"))
      .toMatchObject({ question: "That's far more than you usually record. Is the amount right?", kind: "aside", description: "Emergency fund" });
  });

  it("leaves cards for several payments, or for anything else, as words", () => {
    expect(readLogCard("Save these 2 transactions?\n1. Spent: GH₵5.00 · Food · Tea · 3 Dec 2026\n2. Spent: GH₵3.00 · Food · Bun · 3 Dec 2026")).toBeNull();
    expect(readLogCard("Change Dinner from GH₵60.00 to GH₵70.00?")).toBeNull();
    expect(readLogCard("Spent: GH₵60.00 · Food · Dinner · 3 Dec 2026")).toBeNull();
  });
});
