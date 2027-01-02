import { describe, expect, it } from "vitest";

import { categoryLook as webLook } from "@/app/components/category-look";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/finance/categories";
import { appOverview } from "@/lib/web/app-overview";
import { parseOverviewTransactionQuery } from "@/lib/web/overview";

import { categoryLook } from "../apps/mobile/src/lib/category-look";
import {
  activityDays, activityMonth, activityPath, budgetLine, budgetPage, budgetPaymentsPath, budgetsReady, compared, dayBars, daysLeft,
  lastMonths, listAmount, monthBudgets, recentPayments, rowAmount, rowDetail, whereItWent, type ActivityRow, type Budget, type Overview,
} from "../apps/mobile/src/lib/overview-view";

const row = (over: Partial<ActivityRow> & Pick<ActivityRow, "id">): ActivityRow =>
  ({ date: "2026-12-10", type: "expense", minor: 1_000, amount: "10.00", currency: "GHS", category: "Food", description: "", paymentMethod: "MoMo", ...over }) as ActivityRow;
const transfer = (id: string, date: string): ActivityRow => ({ id, date, type: "transfer", minor: 50_000, amount: "500.00", currency: "GHS", category: "Transfer", description: "MoMo to Absa", paymentMethod: "", from: "MoMo", to: "Absa" });
const budget = (category: string, spentMinor: number, budgetMinor: number, over: Partial<Budget> = {}): Budget =>
  ({ budgetId: category, period: "2026-12", category, amount: (budgetMinor / 100).toFixed(2), currency: "GHS", spentMinor, budgetMinor, remainingMinor: Math.max(0, budgetMinor - spentMinor), ...over });
const month = (value: string, income: number, spent: number) => ({ month: value, label: value, income, spent });

function overview(over: Partial<Overview> = {}): Overview {
  const built = appOverview({
    ledger: { today: "2026-12-10", currency: "GHS", budgets: [], tracked: [] },
    summary: { monthly: [], monthCategories: {}, monthAside: {}, dayTotals: [], totalRowCount: 0 },
    firstPage: { rows: [], total: 0, nextCursor: null, version: "v", queryKey: "q", categories: [] },
  });
  return { ...built, ...over };
}

describe("the app's money rules match the server's", () => {
  it("colours each category as the web does, except the ones the iPhone design recoloured", () => {
    const recoloured = { Personal: "personal", Social: "invest", Emergencies: "urgent", Savings: "income", Investment: "growth", "Loan repayment": "loan", "Something new": "invest" };
    for (const category of [...EXPENSE_CATEGORIES, "Lunch at work", "Groceries", "Uber", "Electricity", "Airtime", "Barber", "Family", "Bank fees"]) {
      if (!(category in recoloured)) expect(categoryLook(category).tone).toBe(webLook(category).tone);
    }
    for (const [category, tone] of Object.entries(recoloured)) expect(categoryLook(category).tone).toBe(tone);
    for (const category of INCOME_CATEGORIES) expect(categoryLook(category, "income").tone).toBe(webLook(category, "income").tone);
  });

  it("asks the paging route for searches and budget payments it accepts", () => {
    for (const path of [activityPath({ show: "aside", search: "  kofi & ama " }, "cursor_1"), activityPath({ show: "all", search: "" }, null), budgetPaymentsPath("Rent & home", null)]) {
      const params = new URLSearchParams(path.split("?")[1]);
      expect(path.startsWith("/api/overview/transactions?")).toBe(true);
      expect(() => parseOverviewTransactionQuery(params)).not.toThrow();
    }
    const search = parseOverviewTransactionQuery(new URLSearchParams(activityPath({ show: "aside", search: " kofi & ama " }, null).split("?")[1]));
    expect(search).toMatchObject({ preset: "all", filters: { search: "kofi & ama", type: "aside", sort: "date-desc" } });
    expect(parseOverviewTransactionQuery(new URLSearchParams(budgetPaymentsPath("Rent & home", null).split("?")[1]))).toMatchObject({ filters: { type: "expense" }, categories: ["Rent & home"] });
  });
});

describe("the Dashboard", () => {
  it("scales each side of the day bars to its own biggest day, flat for days to come", () => {
    const bars = dayBars("2026-12", "2026-12-10", [
      { date: "2026-12-01", spent: 0, income: 1_000_000 },
      { date: "2026-12-02", spent: 2_000, income: 0 },
      { date: "2026-12-03", spent: 100, income: 0 },
      { date: "2026-11-30", spent: 999_999, income: 0 },
    ]);
    expect(bars).toHaveLength(31);
    expect(bars[0]).toEqual({ day: 1, when: "past", income: 1, spent: 2 / 26 });
    expect(bars[1]).toEqual({ day: 2, when: "past", income: 2 / 26, spent: 1 });
    expect(bars[2].spent).toBe(4 / 26);
    expect(bars[9].when).toBe("today");
    expect(bars[10].when).toBe("future");
    expect(dayBars("2026-11", "2026-12-10", []).every((bar) => bar.when === "past")).toBe(true);
  });

  it("names the three biggest categories and folds the rest into Everything else", () => {
    const view = overview({ monthCategories: { "2026-12": [{ category: "Rent & home", minor: 900 }, { category: "Food", minor: 500 }, { category: "Transport", minor: 300 }, { category: "Fees", minor: 20 }, { category: "Misc", minor: 10 }] } });
    expect(whereItWent(view, "2026-12")).toEqual([
      { label: "Rent & home", minor: 900, rest: false }, { label: "Food", minor: 500, rest: false }, { label: "Transport", minor: 300, rest: false }, { label: "Everything else", minor: 30, rest: true },
    ]);
    expect(whereItWent(view, "2026-11")).toEqual([]);
  });

  it("names savings and investments in where it went, however small, and still adds up", () => {
    const put = [{ category: "Food", minor: 900 }, { category: "Transport", minor: 500 }, { category: "People", minor: 300 }, { category: "Misc", minor: 50 }, { category: "Savings", minor: 40 }, { category: "Investment", minor: 10 }];
    const slices = whereItWent(overview({ monthCategories: { "2026-12": put } }), "2026-12");
    expect(slices.map((slice) => slice.label)).toEqual(["Food", "Transport", "People", "Savings", "Investment", "Everything else"]);
    expect(slices.reduce((sum, slice) => sum + slice.minor, 0)).toBe(1_800);
  });

  it("compares with the month before, or says there's nothing to compare yet", () => {
    expect(compared(overview(), "2026-12")).toEqual({ kind: "empty", before: "November" });
    const view = overview({
      monthly: [month("2026-11", 0, 20_000), month("2026-12", 0, 30_000)],
      monthCategories: {
        "2026-11": [{ category: "Food", minor: 15_000 }, { category: "Fees", minor: 3_000 }, { category: "Misc", minor: 2_000 }],
        "2026-12": [{ category: "Food", minor: 15_000 }, { category: "Rent & home", minor: 8_000 }, { category: "Transport", minor: 5_000 }, { category: "Misc", minor: 2_000 }],
      },
    });
    const result = compared(view, "2026-12");
    expect(result).toMatchObject({ kind: "rows", before: "November", spent: 30_000, spentBefore: 20_000 });
    if (result.kind !== "rows") throw new Error("expected rows");
    expect(result.rows.map((item) => [item.label, item.previous, item.change])).toEqual([
      ["Food", 15_000, "Same"], ["Rent & home", 0, "+GHS 80"], ["Transport", 0, "+GHS 50"], ["Everything else", 5_000, "−GHS 30"],
    ]);
  });

  it("lines up six months once there are two to show, with what was kept on average", () => {
    expect(lastMonths(overview({ monthly: [month("2026-12", 100, 50)] }), "2026-12")).toEqual({ kind: "empty" });
    const result = lastMonths(overview({ monthly: [month("2026-10", 100_000, 120_000), month("2026-12", 100_000, 110_000)] }), "2026-12");
    expect(result).toMatchObject({ kind: "months", kept: "−GHS 150.00", keptDown: true, most: 120_000 });
    if (result.kind !== "months") throw new Error("expected months");
    expect(result.months.map((item) => item.label)).toEqual(["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    expect(result.months.at(-1)?.current).toBe(true);
  });

  it("puts over-budget budgets first, then by name, in the account's currency only", () => {
    const view = overview({ budgets: [budget("Transport", 100, 5_000), budget("Food", 62_000, 50_000), budget("Airtime", 0, 2_000), budget("Fees", 99_000, 1_000, { currency: "USD" }), budget("Rent & home", 0, 100, { period: "2026-11" })] });
    expect(monthBudgets(view, "2026-12").map((item) => item.category)).toEqual(["Food", "Airtime", "Transport"]);
    expect(budgetLine(budget("Food", 62_000, 50_000), "GHS")).toEqual({ over: true, fill: 1, state: "GHS 120.00 over", of: "GHS 620.00 of 500.00" });
    expect(budgetLine(budget("Food", 12_500, 50_000), "GHS")).toMatchObject({ over: false, fill: 0.25, state: "GHS 375.00 left" });
  });

  it("folds budgets nobody has spent on into one line", () => {
    expect(budgetsReady([budget("Food", 0, 100)], [{ category: "Transport", spentMinor: 0, offerMinor: null, offerShown: false }])).toBe(true);
    expect(budgetsReady([budget("Food", 1, 100)], [])).toBe(false);
    expect(budgetsReady([], [])).toBe(false);
  });

  it("lists the six latest payments, leaving out moves between their own accounts", () => {
    const rows = [transfer("t1", "2026-12-10"), ...Array.from({ length: 8 }, (_, i) => row({ id: `p${i}` }))];
    expect(recentPayments(overview({ firstPage: { rows, total: 9, nextCursor: null, version: "v", queryKey: "q", categories: [] } })).map((item) => item.id)).toEqual(["p0", "p1", "p2", "p3", "p4", "p5"]);
  });
});

describe("Activity", () => {
  it("groups payments by day", () => {
    const days = activityDays([
      row({ id: "a", date: "2026-12-10", type: "income", minor: 10_000, category: "Salary" }),
      row({ id: "b", date: "2026-12-10", minor: 2_500 }),
      row({ id: "c", date: "2026-12-10", minor: 50_000, category: "Savings" }),
      transfer("d", "2026-12-09"),
      row({ id: "e", date: "2026-12-01", minor: 300 }),
    ], "2026-12-10");
    expect(days.map(({ name, shortDate, rows }) => [name, shortDate, rows.length])).toEqual([
      ["Today", "Thu 10 Dec", 3], ["Yesterday", "Wed 9 Dec", 1], ["Tue 1 Dec", null, 1],
    ]);
  });

  it("signs money in and out, and leaves only transfers unsigned", () => {
    expect(rowAmount(row({ id: "a", type: "income", minor: 4_500, category: "Salary" }))).toEqual({ text: "+GHS 45.00", tone: "in" });
    expect(rowAmount(row({ id: "b", minor: 4_500 }))).toEqual({ text: "−GHS 45.00", tone: "out" });
    expect(rowAmount(row({ id: "c", minor: 4_500, category: "Investment" }))).toEqual({ text: "−GHS 45.00", tone: "out" });
    expect(rowAmount(transfer("d", "2026-12-10"))).toEqual({ text: "GHS 500.00", tone: "moved" });
  });

  it("signs only money in on a list, where money out is told by its colour", () => {
    expect(listAmount(row({ id: "a", minor: 300_000 }))).toBe("GHS 3,000.00");
    expect(listAmount(row({ id: "b", type: "income", minor: 1_543_845, category: "Salary" }))).toBe("+GHS 15,438.45");
    expect(listAmount(row({ id: "c", minor: 4_500, category: "Investment" }))).toBe("GHS 45.00");
    expect(listAmount(transfer("d", "2026-12-10"))).toBe("GHS 500.00");
  });

  it("opens a payment to its category, how it was paid, when and what, and a transfer to its accounts", () => {
    expect(rowDetail(row({ id: "a", date: "2026-12-09", description: "Lunch", paymentMethod: " " }), "2026-12-10")).toEqual([["Category", "Food"], ["Paid with", "Manual / cash"], ["When", "Yesterday"], ["Name", "Lunch"]]);
    expect(rowDetail(transfer("t", "2026-12-01"), "2026-12-10")).toEqual([["From", "MoMo"], ["To", "Absa"], ["When", "Tue 1 Dec"]]);
  });

  it("shows this month's money in and out in whole units", () => {
    expect(activityMonth(overview({ monthly: [month("2026-12", 980_000, 234_049)] }))).toEqual({ income: "+GHS 9,800", spent: "−GHS 2,340" });
    expect(activityMonth(overview())).toEqual({ income: "GHS 0", spent: "GHS 0" });
  });
});

describe("Budgets", () => {
  it("keeps a budget's payments in its month and stops once a page reaches back before it", () => {
    const page = budgetPage([row({ id: "a", date: "2026-12-03" }), row({ id: "b", date: "2026-12-01" })], "2026-12");
    expect(page).toEqual({ found: [expect.objectContaining({ id: "a" }), expect.objectContaining({ id: "b" })], done: false });
    expect(budgetPage([row({ id: "c", date: "2026-11-30" })], "2026-12")).toEqual({ found: [], done: true });
  });

  it("counts the days left in the month, today included", () => {
    expect(daysLeft("2026-12", "2026-12-10")).toBe(22);
    expect(daysLeft("2026-11", "2026-12-10")).toBe(0);
    expect(daysLeft("2027-02", "2026-12-10")).toBe(28);
  });
});
