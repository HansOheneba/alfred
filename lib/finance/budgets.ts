import { zonedYmd } from "@/lib/finance/dates";
import { toMinor } from "@/lib/finance/money";
import type { BudgetRecord, TransactionRecord } from "@/lib/finance/types";

export type BudgetMath = {
  spentMinor: number;
  budgetMinor: number;
  remainingMinor: number;
};

export function budgetStart(budget: Pick<BudgetRecord, "period" | "createdAt">, timeZone: string): string | null {
  let made: string;
  try { made = zonedYmd(new Date(budget.createdAt), timeZone); } catch { return null; }
  return made.slice(0, 7) === budget.period && !made.endsWith("-01") ? made : null;
}

export type BudgetStartRow = { period: string; category: string; currency: string; start: string };

export function budgetStarts(budgets: Pick<BudgetRecord, "period" | "category" | "currency" | "createdAt">[], timeZone: string): BudgetStartRow[] {
  return budgets.flatMap((budget) => {
    const start = budgetStart(budget, timeZone);
    return start ? [{ period: budget.period, category: budget.category, currency: budget.currency, start }] : [];
  });
}

export const beforeBudgetStartSql = (alias: string, starts: string) => `exists(select 1 from jsonb_to_recordset(${starts}) s(period text,category text,currency text,start text)
  where s.period=substring(${alias}.date,1,7) and s.category=${alias}.category and s.currency=${alias}.currency and ${alias}.date<s.start)`;

export function budgetMath(budget: BudgetRecord, transactions: TransactionRecord[], timeZone = "UTC"): BudgetMath {
  const from = budgetStart(budget, timeZone);
  const spentMinor = transactions
    .filter(
      (item) =>
        item.userId === budget.userId &&
        item.status === "active" &&
        item.type === "expense" &&
        item.category === budget.category &&
        item.currency === budget.currency &&
        item.transactionDate.startsWith(budget.period) &&
        (from === null || item.transactionDate >= from),
    )
    .reduce((sum, item) => sum + toMinor(item.amount), 0);
  const budgetMinor = toMinor(budget.amount);
  return {
    spentMinor,
    budgetMinor,
    remainingMinor: budgetMinor - spentMinor,
  };
}
