import { describe, expect, it, vi } from "vitest";

import { historyIn, perGhsIn, portfolioIn } from "@/lib/investments/shown-currency";
import type { Portfolio } from "@/lib/investments/value";

const portfolio = {
  totalGhs: 1500, investedGhs: 1000, gainGhs: 500, usdGhs: 15,
  byKind: [{ kind: "us_stocks", label: "US stocks", valueGhs: 1500 }],
  items: [{ value: 100, valueGhs: 1500, investedGhs: 1000, gainGhs: 500 }],
} as unknown as Portfolio;

describe("investment totals in their currency", () => {
  it("uses the portfolio's own dollar rate for dollars, and asks nothing", async () => {
    const rates = vi.fn();
    expect(await perGhsIn("USD", 15, rates)).toBe(1 / 15);
    expect(await perGhsIn("GHS", 15, rates)).toBe(1);
    expect(rates).not.toHaveBeenCalled();
  });

  it("reads today's rate for other currencies, and stays in cedis without one", async () => {
    expect(await perGhsIn("EUR", 15, async () => ({ GHS: 0.06 }))).toBe(0.06);
    expect(await perGhsIn("EUR", 15, async () => null)).toBeNull();
  });

  it("moves the cedi totals and leaves each investment's own value", () => {
    const shown = portfolioIn(portfolio, 1 / 15);
    expect(shown.totalGhs).toBeCloseTo(100);
    expect(shown.investedGhs).toBeCloseTo(1000 / 15);
    expect(shown.byKind[0].valueGhs).toBeCloseTo(100);
    expect(shown.items[0]).toMatchObject({ value: 100 });
    expect(shown.items[0].valueGhs).toBeCloseTo(100);
    expect(historyIn([{ month: "2026-11", putInGhs: 300 }], 1 / 15)[0].putInGhs).toBeCloseTo(20);
  });
});
