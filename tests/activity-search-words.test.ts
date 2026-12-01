import { describe, expect, it } from "vitest";

import type { LedgerRow } from "@/lib/finance/analytics";
import { filterOverviewTransactions, searchTerms } from "@/lib/web/overview-transactions";

const row = (id: string, minor: number, description: string, category: string): LedgerRow =>
  ({ id, date: "2026-12-01", type: "expense", minor, amount: (minor / 100).toFixed(2), currency: "GHS", category, description, paymentMethod: "" });
const rows = [row("a", 5000, "Bolt", "Transport"), row("b", 4800, "Bolt", "Transport"), row("c", 5000, "Kenkey", "Food")];
const find = (search: string) => filterOverviewTransactions(rows, { search, type: "all", category: "all", sort: "date-desc" }).map((item) => item.id);

describe("Activity search", () => {
  it("finds a payment from how people say it", () => {
    expect(find("50 on bolt")).toEqual(["a"]);
    expect(find("bolt 50")).toEqual(["a"]);
    expect(find("bolt")).toEqual(["b", "a"]);
    expect(find("transport")).toEqual(["b", "a"]);
    expect(find("50")).toEqual(["c", "a"]);
  });
  it("keeps a filler word when it's all there is", () => {
    expect(searchTerms("on")).toEqual([{ text: "on", minor: null }]);
    expect(searchTerms("1,200.50 at shop")).toEqual([{ text: "1,200.50", minor: 120050 }, { text: "shop", minor: null }]);
  });
});

describe("Activity's order", () => {
  it("puts the latest-recorded payment of a day first when newest is first", () => {
    const day = [row("first", 100, "Tea", "Food"), row("second", 200, "Bread", "Food"), { ...row("older", 300, "Rice", "Food"), date: "2026-11-30" }];
    expect(filterOverviewTransactions(day, { search: "", type: "all", category: "all", sort: "date-desc" }).map((item) => item.id)).toEqual(["second", "first", "older"]);
    expect(filterOverviewTransactions(day, { search: "", type: "all", category: "all", sort: "date-asc" }).map((item) => item.id)).toEqual(["older", "first", "second"]);
  });
});
