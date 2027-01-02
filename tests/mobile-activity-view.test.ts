import { describe, expect, it } from "vitest";

import { BETWEEN_ACCOUNTS as SERVER_BETWEEN, reasonChoices } from "@/lib/bank/reason-choices";
import { filterOverviewTransactions } from "@/lib/web/overview-transactions";
import { parseOverviewTransactionQuery } from "@/lib/web/overview";

import {
  activityQuery, activitySubtitle, activityTitle, BETWEEN_ACCOUNTS, filterCategories, filterChips, filterWays, isTextReason, needsCategory, NO_FILTERS, nothingText,
  payIcon, readDownTo, reasonList, reasonTarget, rowTime, swapRow, toggled, whenText, withCategory, type ActivityFilters, type PageResult,
} from "../apps/mobile/src/lib/activity-view";
import { UNKNOWN_LOOK, categoryLook } from "../apps/mobile/src/lib/category-look";
import { activityPath, isPlainQuery, type ActivityRow, type LedgerRow } from "../apps/mobile/src/lib/overview-view";

const row = (over: Partial<LedgerRow> = {}): LedgerRow =>
  ({ id: "a", date: "2026-12-10", type: "expense", minor: 9_600, amount: "96.00", currency: "GHS", category: "Food", description: "Chop Bar", paymentMethod: "MoMo", ...over });
const transfer: ActivityRow = { id: "transfer:text-1", date: "2026-12-10", type: "transfer", minor: 20_000, amount: "200.00", currency: "GHS", category: "", description: "MoMo to Bank", paymentMethod: "", from: "MoMo", to: "Bank" };
const filters = (over: Partial<ActivityFilters>): ActivityFilters => ({ ...NO_FILTERS, ...over });

describe("a row in Activity", () => {
  it("says what it was for and how it was paid", () => {
    expect(activitySubtitle(row())).toBe("Food · MoMo");
    expect(activitySubtitle(row({ paymentMethod: "Manual / cash" }))).toBe("Food · Cash");
    expect([activityTitle(transfer), activitySubtitle(transfer)]).toEqual(["Transfer", "MoMo to Bank"]);
  });

  it("asks for a category on a payment that logged itself, with or without the server's new field", () => {
    for (const waiting of [row({ category: "Money out", uncategorized: true }), row({ category: "Money out" }), row({ type: "income", category: "Money in" }), row({ category: "" })]) {
      expect(needsCategory(waiting)).toBe(true);
      expect(activitySubtitle(waiting)).toBe("MoMo");
      expect(categoryLook(waiting.category, waiting.type)).toEqual(UNKNOWN_LOOK);
    }
    expect(needsCategory(row())).toBe(false);
    expect(needsCategory(transfer)).toBe(false);
  });

  it("drops the tag in place once a category is saved", () => {
    const waiting = row({ category: "Money out", uncategorized: true });
    const rows = swapRow([row({ id: "b" }), waiting], "a", withCategory(waiting, "Transport"));
    expect(rows.map((item) => [item.id, needsCategory(item), activitySubtitle(item)])).toEqual([["b", false, "Food · MoMo"], ["a", false, "Transport · MoMo"]]);
    expect(swapRow(rows, "b", null).map((item) => item.id)).toEqual(["a"]);
  });

  it("shows a held payment as pending and never asks about it", () => {
    const held = row({ category: "Money out", receipt: { occurredAt: null, status: "hold", sourceLabel: "MoMo" } });
    expect([activitySubtitle(held), needsCategory(held)]).toEqual(["Pending", false]);
  });

  it("gives the time only when it is known", () => {
    const occurredAt = new Date(2026, 11, 10, 13, 14).toISOString();
    expect(whenText(row({ receipt: { occurredAt, status: "confirmed", sourceLabel: "" } }), "2026-12-10")).toBe("Today, 1:14 PM");
    expect(whenText(row({ receipt: { occurredAt: new Date(2026, 11, 10, 0, 5).toISOString(), status: "confirmed", sourceLabel: "" } }), "2026-12-11")).toBe("Yesterday, 12:05 AM");
    expect(whenText(row(), "2026-12-10")).toBe("Today");
    expect(whenText(transfer, "2026-12-10")).toBe("Today");
    expect(whenText({ ...transfer, occurredAt }, "2026-12-10")).toBe("Today, 1:14 PM");
  });

  it("shows the time on a row, and nothing for one typed in by hand", () => {
    const occurredAt = new Date(2026, 11, 10, 16, 5).toISOString();
    expect(rowTime(row({ receipt: { occurredAt, status: "confirmed", sourceLabel: "MoMo" } }))).toBe("4:05 PM");
    expect(rowTime({ ...transfer, occurredAt })).toBe("4:05 PM");
    expect([rowTime(row()), rowTime(row({ receipt: { occurredAt: null, status: "confirmed", sourceLabel: "Cash" } })), rowTime(transfer)]).toEqual(["", "", ""]);
  });
});

describe("filters", () => {
  const methods = ["Cash", "MTN MoMo", "Manual / cash"];

  it("offers each category and way of paying once, in plain words", () => {
    expect(filterCategories(["Food", "Money in", "Money out", ""])).toEqual(["No category", "Food"]);
    expect(filterCategories(["Food"])).toEqual(["Food"]);
    expect(filterWays(methods)).toEqual(["Cash", "MTN MoMo"]);
  });

  it("asks the server for everything picked together, and finds the right payments", () => {
    const picked = filters({ show: "expense", categories: ["No category", "Food"], paid: ["Cash"] });
    const query = parseOverviewTransactionQuery(new URLSearchParams(activityPath(activityQuery(picked, " chop ", methods), null).split("?")[1]));
    expect(query).toMatchObject({ preset: "all", filters: { type: "expense", search: "chop" }, categories: ["Money out", "Money in", "Food"], paid: ["Cash", "Manual / cash"] });
    const rows = [
      row({ id: "cash", paymentMethod: "Cash" }), row({ id: "manual", paymentMethod: "" }), row({ id: "waiting", category: "Money out", paymentMethod: "Cash" }),
      row({ id: "momo" }), row({ id: "transport", category: "Transport", paymentMethod: "Cash" }), row({ id: "other shop", description: "Bolt", paymentMethod: "Cash" }),
    ];
    expect(filterOverviewTransactions(rows, query.filters, query).map((item) => item.id).sort()).toEqual(["cash", "manual", "waiting"]);
  });

  it("sends no new parameters when nothing is picked", () => {
    const query = activityQuery(NO_FILTERS, "", methods);
    expect(isPlainQuery(query)).toBe(true);
    expect(activityPath(query, null)).not.toMatch(/tx_cats|tx_paid/);
    expect(isPlainQuery(activityQuery(filters({ paid: ["Cash"] }), "", methods))).toBe(false);
  });

  it("removes one filter at a time from its chip", () => {
    const on = filters({ show: "income", categories: ["Food", "Transport"], paid: ["MoMo"] });
    const chips = filterChips(on);
    expect(chips.map((chip) => chip.label)).toEqual(["Income", "Food", "Transport", "MoMo"]);
    expect(chips.map((chip) => chip.without)).toEqual([{ ...on, show: "all" }, { ...on, categories: ["Transport"] }, { ...on, categories: ["Food"] }, { ...on, paid: [] }]);
    expect(filterChips(NO_FILTERS)).toEqual([]);
    expect(toggled(["Food"], "Transport")).toEqual(["Food", "Transport"]);
  });

  it("says why nothing matches", () => {
    expect([nothingText(1, ""), nothingText(2, ""), nothingText(3, "")]).toEqual(["No payments fit this filter", "No payments fit both filters", "No payments fit these filters"]);
    expect(nothingText(0, " kofi ")).toBe("No payments match “kofi”");
  });
});

describe("what it was for", () => {
  it("files a text's payment only with the choices the server takes", () => {
    expect(BETWEEN_ACCOUNTS).toBe(SERVER_BETWEEN);
    for (const [kind, direction] of [["expense", "out"], ["income", "in"]] as const) {
      const { first, more } = reasonList(kind, [], null);
      expect([...first, BETWEEN_ACCOUNTS].sort()).toEqual([...reasonChoices(direction)].sort());
      for (const choice of [...first, BETWEEN_ACCOUNTS]) expect(isTextReason(kind, choice)).toBe(true);
      expect(more.filter((choice) => first.includes(choice))).toEqual([]);
    }
    expect(isTextReason("expense", "Rent & home")).toBe(false);
  });

  it("puts the payment's own category and theirs within reach", () => {
    const custom = [{ categoryId: "1", name: "Church", type: "expense" as const }, { categoryId: "2", name: "Side work", type: "income" as const }];
    const { first, more } = reasonList("expense", custom, "Rent & home");
    expect(first[0]).toBe("Rent & home");
    expect(more[0]).toBe("Church");
    expect(more).not.toContain("Side work");
    expect(more).not.toContain("Rent & home");
    expect(reasonList("expense", custom, "Money out").first).not.toContain("Money out");
  });

  it("points at the payment, or at the text behind a transfer or a payment still settling", () => {
    const id = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
    expect(reasonTarget(row({ id }))).toEqual({ transactionId: id });
    expect(reasonTarget(transfer)).toEqual({ bankMessageId: "text-1" });
    expect(reasonTarget(row({ id: `accounting:bank:${id}` }))).toEqual({ bankMessageId: id });
    expect(reasonTarget(row({ id: `accounting-fee:bank:${id}` }))).toBeNull();
  });

  it("draws how it was paid", () => {
    expect(["MTN MoMo", "Cash", "Visa card", "Ecobank"].map(payIcon)).toEqual(["iphone", "banknote", "creditcard", "building.columns"]);
  });
});

describe("reading the list again after a change", () => {
  const pages: Record<string, PageResult> = {
    start: { ok: true, page: { rows: [row({ id: "1" }), row({ id: "2" })], total: 5, nextCursor: "two" } },
    two: { ok: true, page: { rows: [row({ id: "3" }), row({ id: "4" })], total: 5, nextCursor: "three" } },
    three: { ok: true, page: { rows: [row({ id: "5" })], total: 5, nextCursor: null } },
  };
  const read = async (cursor: string | null) => pages[cursor ?? "start"];

  it("goes as far down as the list already did, and no further", async () => {
    const shown = async (count: number) => {
      const result = await readDownTo(read, count);
      return result.ok ? [result.page.rows.length, result.page.nextCursor] : null;
    };
    expect([await shown(0), await shown(3), await shown(50)]).toEqual([[2, "two"], [4, "three"], [5, null]]);
  });

  it("stops at the first page that fails", async () => {
    const failed = { ok: false as const, stale: true, text: "Changed" };
    expect(await readDownTo(async (cursor) => (cursor ? failed : pages.start), 4)).toEqual(failed);
  });
});
