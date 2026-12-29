import { describe, expect, it } from "vitest";

import { monthMarks } from "../apps/mobile/src/lib/chart-shape";
import { firstSteps, loggedAmount, paymentAmount } from "../apps/mobile/src/lib/dashboard-view";

const spent = (day: number, minor: number, income = 0) => ({ date: `2026-11-${String(day).padStart(2, "0")}`, spent: minor, income });

describe("the month's bars", () => {
  it("are a flat row of marks with nothing logged", () => {
    const { shape, days } = monthMarks("2026-11", [{ date: "2026-10-31", spent: 900, income: 0 }]);
    expect(shape).toBe("empty");
    expect(days).toHaveLength(30);
    expect(days.every((day) => day.height === 0 && !day.logged)).toBe(true);
  });

  it("stay flat on the first two days of spending, and colour the days logged", () => {
    for (const totals of [[spent(28, 4500)], [spent(27, 100), spent(28, 4500)], [spent(1, 0, 90000), spent(2, 0, 500), spent(28, 4500)]]) {
      const { shape, days } = monthMarks("2026-11", totals);
      expect(shape).toBe("flat");
      expect(days.every((day) => day.height === 0)).toBe(true);
      expect(days.filter((day) => day.logged)).toHaveLength(totals.length);
    }
  });

  it("rise from the third day of spending, against the biggest", () => {
    const { shape, days } = monthMarks("2026-11", [spent(1, 1000), spent(2, 500), spent(4, 700), spent(5, 0, 90000)]);
    expect(shape).toBe("bars");
    expect(days.slice(0, 5).map((day) => day.height)).toEqual([1, 0.5, 0, 0.7, 0]);
    expect(days.slice(0, 5).map((day) => day.tall)).toEqual([true, false, false, true, false]);
    expect(days[4].logged).toBe(true);
  });
});

describe("Get Started", () => {
  const nothing = { hasPayments: false, budgets: [], tracked: [], dayTotals: [] };
  const tracked = [{ category: "Food", spentMinor: 0, offerMinor: null, offerShown: false }];
  const done = (facts: Partial<Parameters<typeof firstSteps>[0]>) => firstSteps({ ...nothing, ...facts })?.map((step) => step.done);

  it("ticks what the person has done, and goes once both are", () => {
    expect(done({})).toEqual([false, false]);
    expect(done({ hasPayments: true, dayTotals: [spent(28, 4500)] })).toEqual([true, false]);
    expect(done({ tracked })).toEqual([false, true]);
    expect(done({ hasPayments: true, tracked, dayTotals: [spent(28, 4500)] })).toBeUndefined();
  });

  it("doesn't hold back someone who logs without a budget", () => {
    expect(done({ hasPayments: true, dayTotals: [spent(1, 1), spent(2, 1), spent(3, 1)] })).toBeUndefined();
  });
});

describe("amounts", () => {
  it("mark only money coming in, in the person's own currency", () => {
    expect(paymentAmount("expense", 9600, "NGN")).toBe("NGN 96.00");
    expect(paymentAmount("income", 490000, "NGN")).toBe("+NGN 4,900.00");
    expect(loggedAmount({ id: "1", description: "Chop Bar", category: "Food", type: "expense", amount: "1296.5", currency: "NGN", time: "1:14 PM" })).toBe("NGN 1,296.50");
  });
});
