import { expect, it } from "vitest";
import { buildDisplayInsightFacts, formatDisplayInsights } from "@/lib/finance/display-insight-facts";
import { buildInsights } from "@/lib/finance/insights";
import type { TransactionRecord } from "@/lib/finance/types";

const OWNER = "00000000-0000-4000-8000-000000000042", TODAY = "2026-11-20";
const row = (id: number, date: string, amount: string, category: string, type: "expense" | "income" = "expense"): TransactionRecord => ({
  rowNumber: id, transactionId: `7a1b2c3d-5555-4555-8555-${String(id).padStart(12, "0")}`, createdAt: `${date}T12:00:00.000Z`, transactionDate: date,
  userId: OWNER, type, amount, currency: "GHS", category, description: category, paymentMethod: "", notes: "", status: "active", updatedAt: `${date}T12:00:00.000Z`, sourceUpdateId: `t:${id}`,
});
const input = (transactions: TransactionRecord[]) => ({ userId: OWNER, currency: "GHS", range: { start: "2026-11-01", end: "2026-11-30" }, today: TODAY, transactions, budgets: [] });

it("a month where the only money out was put into savings still says what was put into savings", () => {
  const month = [row(1, "2026-11-03", "3000.00", "Salary", "income"), row(2, "2026-11-04", "500.00", "Savings")];
  const chat = buildInsights(input(month));
  const web = formatDisplayInsights(buildDisplayInsightFacts(input(month)), []);
  const withFood = buildInsights(input([...month, row(3, "2026-11-05", "10.00", "Food")]));
  expect(withFood).toContain("Put into savings: GH₵500.00.");
  expect(chat).toContain("Put into savings: GH₵500.00.");
  expect(web).toContain("Put into savings: GH₵500.00.");
});
