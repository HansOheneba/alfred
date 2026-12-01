import { notFound } from "next/navigation";
import { Suspense } from "react";

import { BudgetsScreen } from "@/app/budgets/budgets";
import { AppShell } from "@/app/components/app-shell";
import type { LedgerBudget } from "@/lib/web/ledger";

const budget = (n: number, period: string, category: string, budgetMinor: number, spentMinor: number): LedgerBudget =>
  ({ budgetId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, period, category, amount: (budgetMinor / 100).toFixed(2), currency: "GHS", budgetMinor, spentMinor, remainingMinor: Math.max(0, budgetMinor - spentMinor) });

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
  // "starting": what onboarding used to make, limits guessed from income. "tracking": what it makes now.
  const starting = [budget(21, "2026-11", "Food", 120000, 0), budget(22, "2026-11", "Rent & home", 250000, 0), budget(23, "2026-11", "Transport", 40000, 0)];
  const budgets = state === "none" || state === "tracking" ? [] : state === "starting" ? starting : state === "new" ? october : [...october, ...november];
  const tracked = state === "tracking" ? [
    { category: "Food", spentMinor: 148000, offerMinor: 150000, offerShown: true },
    { category: "Rent & home", spentMinor: 220000, offerMinor: null, offerShown: false },
    { category: "Transport", spentMinor: 62000, offerMinor: null, offerShown: false },
  ] : [];
  return (
    <AppShell current="budgets" name="Ama">
      <BudgetsScreen
        currency="GHS"
        today="2026-11-29"
        budgets={budgets}
        used={["Groceries", "Transport", "Eating out", "Utilities", "Haircuts"]}
        tracked={tracked}
      />
    </AppShell>
  );
}
