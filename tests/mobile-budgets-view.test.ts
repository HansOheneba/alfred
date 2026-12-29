import { describe, expect, it } from "vitest";

import { capMinor } from "@/lib/finance/amount-cap";
import { saveBudgetFor } from "@/lib/finance/budget-save";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { NEARLY_SHARE } from "@/lib/reminders/budget-alerts";

import { amountReady, decimalsFor, pressKey, quickAmounts, shownAmount, type PadKey } from "../apps/mobile/src/lib/budget-edit";
import { budgetHero, daysText, inOrder, leftToCopy, noBudgets, notCopied, splitTracked, swipedBy } from "../apps/mobile/src/lib/budgets-view";
import type { Budget } from "../apps/mobile/src/lib/overview-view";

const budget = (category: string, spent: number, limit: number, period = "2026-11"): Budget =>
  ({ budgetId: `${category}-${period}`, period, category, amount: limit.toFixed(2), currency: "GHS", spentMinor: spent * 100, budgetMinor: limit * 100, remainingMinor: (limit - spent) * 100 });
const names = (budgets: Budget[]) => budgets.map((item) => item.category);
const NOVEMBER = [budget("Transport", 540, 700), budget("Food", 1480, 1800), budget("Utilities", 650, 600), budget("Subscriptions", 310, 400), budget("Rent & home", 2200, 2500)];

describe("the list of budgets", () => {
  it("puts budgets that are over first, then nearly used, then the rest by name", () => {
    expect(names(inOrder(NOVEMBER, false))).toEqual(["Utilities", "Food", "Rent & home", "Subscriptions", "Transport"]);
    expect(names(inOrder([budget("Data", 10, 100), budget("Food", 80, 100), budget("Zoo", 100, 100)], false))).toEqual(["Food", "Zoo", "Data"]);
  });

  it("calls a budget nearly used when Alfred's own warning does", () => {
    const at = (share: number) => names(inOrder([budget("A", 0, 100), budget("B", share * 100, 100)], false))[0];
    expect(at(NEARLY_SHARE)).toBe("B");
    expect(at(NEARLY_SHARE - 0.01)).toBe("A");
  });

  it("shows a finished month with only the budgets that ended over first", () => {
    const october = [budget("Utilities", 480, 600), budget("Subscriptions", 310, 400), budget("Transport", 745, 700), budget("Food", 1610, 1800)];
    expect(names(inOrder(october, true))).toEqual(["Transport", "Food", "Subscriptions", "Utilities"]);
    expect(daysText("2026-10", "2026-11-29")).toBe("Month ended");
    expect(daysText("2026-11", "2026-11-29")).toBe("2 days left");
    expect(daysText("2026-11", "2026-11-30")).toBe("1 day left");
  });

  it("says what's left, or how far over, in one budget", () => {
    expect(budgetHero(budget("Food", 1480, 1800))).toEqual({ over: false, number: "320", cents: ".00", caption: "left in November", label: "GHS 320.00 left in November" });
    expect(budgetHero(budget("Utilities", 650, 600, "2026-10"))).toMatchObject({ over: true, number: "50", caption: "over in October" });
  });

  it("gives Alfred's suggestions their own card", () => {
    const tracked = [{ category: "Hair", spentMinor: 100, offerMinor: 30000, offerShown: true }, { category: "Church", spentMinor: 100, offerMinor: null, offerShown: false }];
    const { offers, rest } = splitTracked(tracked);
    expect(offers.map((item) => item.category)).toEqual(["Hair"]);
    expect(rest.map((item) => item.category)).toEqual(["Church"]);
  });

  it("goes back a month on a swipe right, on with a swipe left, and never while scrolling", () => {
    expect(swipedBy(80, 10)).toBe(-1);
    expect(swipedBy(-80, 10)).toBe(1);
    expect(swipedBy(30, 0)).toBe(0);
    expect(swipedBy(80, 60)).toBe(0);
  });
});

describe("a month with no budgets", () => {
  const today = "2026-12-01";
  it("offers last month's, or a first one, and nothing for a month that's gone", () => {
    expect(noBudgets({ month: "2026-12", today, before: NOVEMBER, ever: true })).toEqual({ title: "No budgets for December", text: "Keep November’s, or start again.", copyFrom: "November" });
    expect(noBudgets({ month: "2026-12", today, before: [], ever: false })).toMatchObject({ title: "No budgets yet", copyFrom: null });
    expect(noBudgets({ month: "2026-10", today, before: NOVEMBER, ever: true })).toEqual({ title: "No budgets for October", text: null, copyFrom: null });
  });

  it("copies only what the new month doesn't have", () => {
    expect(names(leftToCopy(NOVEMBER, [budget("Food", 0, 900, "2026-12")]))).not.toContain("Food");
    expect(leftToCopy(NOVEMBER, NOVEMBER)).toEqual([]);
    expect(notCopied(["Food"], 5)).toBe("Food didn’t copy.");
    expect(notCopied(["Food", "Data", "Hair"], 5)).toBe("Food, Data and Hair didn’t copy.");
    expect(notCopied(["Food", "Data"], 2)).toBe("Couldn’t copy them. Try again.");
  });

  it("ends with one of each when the copy is sent twice", async () => {
    const store = new MemoryFinanceStore();
    const profile = { profileId: "fictional-owner", currency: "GHS" };
    let id = 0;
    const copy = () => Promise.all(NOVEMBER.map((item) => saveBudgetFor(store, profile, { category: item.category, amount: item.amount, period: "2026-12" }, new Date("2026-12-01T08:00:00Z"), () => `budget-${(id += 1)}`)));
    await Promise.all([copy(), copy()]);
    expect((await store.listBudgets(profile.profileId)).map((item) => item.category).sort()).toEqual(names(NOVEMBER).sort());
  });
});

describe("the number pad", () => {
  const type = (keys: string, decimals: 0 | 2 = 2, start = "") => [...keys].reduce((amount, key) => pressKey(amount, (key === "<" ? "delete" : key) as PadKey, decimals), start);

  it("types an amount with up to two decimals", () => {
    expect(type("1800")).toBe("1800");
    expect(type("12.345")).toBe("12.34");
    expect(type("1.2.3")).toBe("1.23");
    expect(type(".5")).toBe("0.5");
    expect(type("007")).toBe("7");
  });

  it("deletes one at a time, or all of it", () => {
    expect(type("<<", 2, "1800")).toBe("18");
    expect(type(".<")).toBe("");
    expect(type("<")).toBe("");
    expect(pressKey("1800", "clear", 2)).toBe("");
  });

  it("has no decimals in currencies without them", () => {
    expect(["JPY", "XOF", "UGX"].map(decimalsFor)).toEqual([0, 0, 0]);
    expect(["GHS", "USD", "NGN"].map(decimalsFor)).toEqual([2, 2, 2]);
    expect(type("50.5", 0)).toBe("505");
  });

  it("shows the amount as it's typed, and saves only a real one", () => {
    expect(["", "1800", "1234567.5", "0."].map(shownAmount)).toEqual(["0", "1,800", "1,234,567.5", "0."]);
    expect(["", "0", "0.", "0.00"].map(amountReady)).toEqual([false, false, false, false]);
    expect(["12.", "0.01", "1800"].map(amountReady)).toEqual([true, true, true]);
  });
});

describe("quick amounts", () => {
  const spending = (monthCategories: Record<string, [string, number][]>, currency = "GHS") => ({
    today: "2026-12-10",
    currency,
    monthCategories: Object.fromEntries(Object.entries(monthCategories).map(([month, rows]) => [month, rows.map(([category, units]) => ({ category, minor: units * 100 }))])),
  });
  const fresh = { category: "", fromMinor: 0 };

  it("steps up from the limit being changed", () => {
    expect(quickAmounts(spending({}), { category: "Food", fromMinor: 180_000 })).toEqual([1800, 1900, 2000, 2100]);
    expect(quickAmounts(spending({}), { category: "Food", fromMinor: 35_000 })).toEqual([350, 400, 450, 500]);
    expect(quickAmounts(spending({}), { category: "Food", fromMinor: 102_000 })).toEqual([1020, 1040, 1060, 1080]);
    expect(quickAmounts(spending({}), { category: "Food", fromMinor: 24_049 })).toEqual([240, 250, 260, 270]);
    expect(quickAmounts(spending({}, "USD"), { category: "Food", fromMinor: 4_000 })).toEqual([40, 42, 44, 46]);
    expect(quickAmounts(spending({}, "NGN"), { category: "Food", fromMinor: 25_000_000 })).toEqual([250_000, 260_000, 270_000, 280_000]);
  });

  it("starts at what they usually spend on the category", () => {
    const own = spending({ "2026-11": [["People", 220]], "2026-10": [["People", 180]], "2026-08": [["People", 5000]] });
    expect(quickAmounts(own, { category: "People", fromMinor: 0 })).toEqual([200, 210, 220, 230]);
  });

  it("never starts well under what this month has already cost", () => {
    const own = spending({ "2026-12": [["People", 600]], "2026-11": [["People", 200]] });
    expect(quickAmounts(own, { category: "People", fromMinor: 0 })[0]).toBeGreaterThanOrEqual(600);
  });

  it("fits the size of their other categories before there's one of its own", () => {
    const small = spending({ "2026-11": [["Food", 90], ["Transport", 60], ["Data", 25]] });
    const large = spending({ "2026-11": [["Food", 90_000], ["Transport", 60_000], ["Data", 25_000]] });
    expect(quickAmounts(small, fresh)).toEqual([10, 20, 50, 100]);
    expect(quickAmounts(large, fresh)).toEqual([10_000, 20_000, 50_000, 100_000]);
  });

  it("fits the currency when nothing's been spent", () => {
    expect(quickAmounts(spending({}, "GHS"), fresh)).toEqual([100, 200, 500, 1000]);
    expect(quickAmounts(spending({}, "USD"), fresh)).toEqual([10, 20, 50, 100]);
    expect(quickAmounts(spending({}, "NGN"), fresh)).toEqual([10_000, 20_000, 50_000, 100_000]);
  });

  it("knows each currency's size the way the server does", () => {
    for (const currency of ["USD", "GBP", "GHS", "ZAR", "KES", "JPY", "XOF", "UGX"]) {
      expect(quickAmounts(spending({}, currency), fresh)[2] * 1e10 / 50).toBe(capMinor(currency));
    }
  });

  it("always gives four different whole amounts", () => {
    for (const minor of [1, 99, 150, 4_999, 99_999, 123_456_789]) {
      const amounts = quickAmounts(spending({}), { category: "Food", fromMinor: minor });
      expect(new Set(amounts).size).toBe(4);
      expect(amounts.every((amount) => Number.isInteger(amount) && amount > 0)).toBe(true);
    }
  });
});
