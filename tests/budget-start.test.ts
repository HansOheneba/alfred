import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { beforeBudgetStartSql, budgetMath, budgetStart, budgetStarts } from "@/lib/finance/budgets";
import type { BudgetRecord, TransactionRecord } from "@/lib/finance/types";

const budget = (createdAt: string, period = "2026-11"): BudgetRecord => ({ budgetId: "b1", userId: "42", category: "Food", amount: "500.00", currency: "GHS", period, createdAt, updatedAt: createdAt }) as BudgetRecord;
const spend = (transactionDate: string, amount: string) => ({ transactionId: transactionDate, userId: "42", type: "expense", amount, currency: "GHS", category: "Food", description: "Lunch", transactionDate, status: "active", createdAt: transactionDate }) as unknown as TransactionRecord;

describe("a budget counts from the day it was made", () => {
  it("starts on the made date inside its own month, otherwise the whole month", () => {
    expect(budgetStart(budget("2026-11-15T10:00:00Z"), "Africa/Accra")).toBe("2026-11-15");
    expect(budgetStart(budget("2026-11-01T10:00:00Z"), "Africa/Accra")).toBeNull();
    expect(budgetStart(budget("2026-10-28T10:00:00Z"), "Africa/Accra")).toBeNull();
    expect(budgetStart(budget("2026-11-15T10:00:00Z", "2026-10"), "Africa/Accra")).toBeNull();
    // Made late on the 14th in the person's own time zone.
    expect(budgetStart(budget("2026-11-14T23:30:00Z"), "Pacific/Auckland")).toBe("2026-11-15");
    expect(budgetStart(budget("not a date"), "Africa/Accra")).toBeNull();
  });

  it("leaves out spending from before that day", () => {
    const rows = [spend("2026-11-03", "100.00"), spend("2026-11-14", "40.00"), spend("2026-11-15", "60.00"), spend("2026-11-20", "25.00")];
    expect(budgetMath(budget("2026-11-15T10:00:00Z"), rows, "Africa/Accra").spentMinor).toBe(8500);
    expect(budgetMath(budget("2026-10-30T10:00:00Z"), rows, "Africa/Accra").spentMinor).toBe(22500);
  });

  it("does the same in SQL from passed-in start dates", async () => {
    const db = new PGlite();
    await db.exec("create table ledger(date text, category text, currency text, amount int)");
    await db.exec("insert into ledger values ('2026-11-03','Food','GHS',100),('2026-11-15','Food','GHS',60),('2026-11-03','Rent','GHS',7),('2026-12-02','Food','GHS',9)");
    const starts = budgetStarts([budget("2026-11-15T10:00:00Z")], "Africa/Accra");
    expect(starts).toEqual([{ period: "2026-11", category: "Food", currency: "GHS", start: "2026-11-15" }]);
    const { rows } = await db.query<{ total: number }>(`select sum(amount)::int total from ledger l where not ${beforeBudgetStartSql("l", "$1::jsonb")}`, [JSON.stringify(starts)]);
    expect(rows[0].total).toBe(76);
    const none = await db.query<{ total: number }>(`select sum(amount)::int total from ledger l where not ${beforeBudgetStartSql("l", "$1::jsonb")}`, ["[]"]);
    expect(none.rows[0].total).toBe(176);
    await db.close();
  });
});
