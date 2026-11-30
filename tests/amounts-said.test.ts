import { describe, expect, it } from "vitest";

import { amountsSaid, everyAmountSaid } from "@/lib/conversation/amounts-said";

describe("when chat saves a payment without asking", () => {
  it("reads plain, comma and shorthand amounts", () => {
    expect([...amountsSaid("lunch 25, rent GH₵1,500 and 1.2k for the trip, 2m car? 🍔 30")]).toEqual(["25.00", "1500.00", "1200.00", "2000000.00", "30.00"]);
  });

  it("saves when every amount is one they typed", () => {
    expect(everyAmountSaid(["25.00"], "lunch 25")).toBe(true);
    expect(everyAmountSaid(["5.00", "15.00", "10.00"], "trotro 5, waakye 15, airtime 10")).toBe(true);
    expect(everyAmountSaid(["1200.00"], "rent 1.2k")).toBe(true);
  });

  it("asks first when Alfred worked out an amount itself", () => {
    expect(everyAmountSaid(["60.00"], "lunch 50 plus 10 tip")).toBe(false);
    expect(everyAmountSaid(["25.00"], "I bought lunch")).toBe(false);
    expect(everyAmountSaid([], "lunch 25")).toBe(false);
    expect(everyAmountSaid(["50.00"], "spent -50 on food")).toBe(false);
  });
});
