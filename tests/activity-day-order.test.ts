import { describe, expect, it } from "vitest";

import { toLedgerRows } from "@/lib/finance/analytics";
import type { TransactionRecord } from "@/lib/finance/types";
import { filterOverviewTransactions } from "@/lib/web/overview-transactions";

// Found by running the real app: eight payments saved one after another came out on Activity in no
// order at all. Saved payments have random ids, and within a day the rows were being ordered by id,
// so "newest first" only held when the ids happened to fall that way.
const saved = (transactionId: string, description: string, minute: number, transactionDate = "2026-12-02"): TransactionRecord => ({
  rowNumber: minute, transactionId, createdAt: new Date(Date.UTC(2026, 11, 2, 8, minute)).toISOString(), transactionDate, userId: "owner", type: "expense",
  amount: "40.00", currency: "PLN", category: "Food", description, paymentMethod: "", notes: "", status: "active",
  updatedAt: new Date(Date.UTC(2026, 11, 2, 8, minute)).toISOString(), sourceUpdateId: `t:${minute}`,
});
// The ids run against the order the payments were recorded in, the way random ids may.
const records = [
  saved("c0000000-0000-4000-8000-000000000000", "Lunch", 1),
  saved("f0000000-0000-4000-8000-000000000000", "Guitar strings", 2),
  saved("a0000000-0000-4000-8000-000000000000", "Electricity", 3),
  saved("d0000000-0000-4000-8000-000000000000", "Water", 4),
  saved("b0000000-0000-4000-8000-000000000000", "Yesterday's taxi", 5, "2026-12-01"),
];
const shown = (sort: "date-desc" | "date-asc", rows = records) =>
  filterOverviewTransactions(toLedgerRows(rows), { search: "", type: "all", category: "all", sort }).map((row) => row.description);

describe("the order of a day's payments, from saved rows to the list", () => {
  it("shows the payment recorded last first, whatever its id", () => {
    expect(shown("date-desc")).toEqual(["Water", "Electricity", "Guitar strings", "Lunch", "Yesterday's taxi"]);
  });

  it("shows them in the order they were recorded when oldest is first", () => {
    expect(shown("date-asc")).toEqual(["Yesterday's taxi", "Lunch", "Guitar strings", "Electricity", "Water"]);
  });

  it("doesn't depend on the order the rows were read in", () => {
    expect(shown("date-desc", [...records].reverse())).toEqual(["Water", "Electricity", "Guitar strings", "Lunch", "Yesterday's taxi"]);
  });

  it("keeps the order they were read in for payments recorded at the same moment", () => {
    const together = [saved("f0000000-0000-4000-8000-000000000001", "First of two", 9), saved("a0000000-0000-4000-8000-000000000001", "Second of two", 9)];
    expect(shown("date-desc", together)).toEqual(["Second of two", "First of two"]);
  });
});
