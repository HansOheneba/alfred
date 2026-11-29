import { notFound } from "next/navigation";
import { Suspense } from "react";

import { BudgetsScreen } from "@/app/budgets/budgets";
import { AppShell } from "@/app/components/app-shell";
import type { UpcomingBill } from "@/lib/finance/bills";
import type { LedgerBudget } from "@/lib/web/ledger";

const budget = (n: number, period: string, category: string, budgetMinor: number, spentMinor: number): LedgerBudget =>
  ({ budgetId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, period, category, amount: (budgetMinor / 100).toFixed(2), currency: "GHS", budgetMinor, spentMinor, remainingMinor: Math.max(0, budgetMinor - spentMinor) });
const bill = (id: string, name: string, renewalDate: string, amount: string | null): UpcomingBill =>
  ({ id, name, nextDate: renewalDate, renewalDate, amount, currency: "GHS", cadence: "monthly", active: true } as UpcomingBill);

/** Budgets with the design's made-up numbers, for checking it without signing in. Never in a production build. */
export default function BudgetsStudy({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const state = (await searchParams).state;
  const october = [budget(11, "2026-10", "Transport", 50000, 47000), budget(12, "2026-10", "Groceries", 120000, 98000)];
  const november = [
    budget(1, "2026-11", "Transport", 50000, 62000),
    budget(2, "2026-11", "Groceries", 120000, 88000),
    budget(3, "2026-11", "Eating out", 40000, 21000),
    budget(4, "2026-11", "Utilities", 30000, 20000),
  ];
  const budgets = state === "new" ? october : [...october, ...november];
  return (
    <AppShell current="budgets" name="Ama">
      <BudgetsScreen
        currency="GHS"
        today="2026-11-29"
        budgets={budgets}
        upcoming={[bill("b1", "Rent", "2026-12-01", "2200.00"), bill("b2", "Netflix", "2026-12-03", "65.00"), bill("b3", "ECG prepaid", "2026-12-05", null)]}
        used={["Groceries", "Transport", "Eating out", "Utilities", "Haircuts"]}
      />
    </AppShell>
  );
}
