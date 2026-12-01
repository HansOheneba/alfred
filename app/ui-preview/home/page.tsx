import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { HomeScreen } from "@/app/dashboard/home";
import { HomeSkeleton } from "@/app/dashboard/home-skeleton";
import type { LedgerRow } from "@/lib/finance/analytics";
import type { TrackedCard } from "@/lib/finance/budget-offer";
import type { LedgerBudget } from "@/lib/web/ledger";
import { setupSteps } from "@/lib/web/home-setup";

const row = (id: string, date: string, type: LedgerRow["type"], minor: number, category: string, description: string): LedgerRow =>
  ({ id, date, type, minor, amount: (minor / 100).toFixed(2), currency: "GHS", category, description, paymentMethod: "" });
const budget = (category: string, spent: number, limit: number): LedgerBudget =>
  ({ budgetId: category, period: "2026-11", category, amount: (limit / 100).toFixed(2), currency: "GHS", spentMinor: spent, budgetMinor: limit, remainingMinor: limit - spent });

/** Home with the design's made-up numbers, for checking it without signing in. Never in a production build. */
export default function HomeStudy({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state } = await searchParams;
  // "tracking": categories picked at onboarding, a few weeks of spending, one limit offered.
  if (state === "tracking") return <AppShell current="dashboard" name="Ama"><Tracking /></AppShell>;
  // "new": nothing at all. "starting": budgets from onboarding, nothing logged yet. "started": earned and budgeted, no spend yet.
  const fresh = state === "new" || state === "starting" || state === "started";
  const setUp = state === "starting" || state === "started";
  if (state === "loading") return <AppShell current="dashboard" name="Ama"><HomeSkeleton /></AppShell>;
  const months = ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  return (
    <AppShell current="dashboard" name="Ama">
      <HomeScreen
        name="Ama"
        currency="GHS"
        today="2026-11-29"
        monthly={months.map((month, i) => (fresh ? { month, income: 0, spent: 0 } : { month, income: i === 11 ? 980000 : 900000, spent: i === 11 ? 624000 : 500000 + i * 10000 }))}
        monthCategories={fresh ? {} : {
          "2026-11": [{ category: "Rent & home", minor: 220000 }, { category: "Food", minor: 148000 }, { category: "Utilities", minor: 65000 }, { category: "Transport", minor: 62000 }, { category: "Eating out", minor: 41000 }, { category: "Data", minor: 88000 }],
          "2026-10": [{ category: "Rent & home", minor: 220000 }, { category: "Food", minor: 120000 }, { category: "Transport", minor: 40000 }],
        }}
        budgets={setUp ? [budget("Food", 0, 120000), budget("Rent & home", 0, 250000), budget("Transport", 0, 40000), budget("Utilities", 0, 30000)] : fresh ? [] : [budget("Transport", 62000, 50000), budget("Food", 148000, 180000), budget("Eating out", 41000, 60000)]}
        recent={fresh ? [] : [row("1", "2026-11-29", "expense", 34260, "Food", "Melcom Groceries"), row("2", "2026-11-29", "expense", 4800, "Transport", "Bolt"), row("3", "2026-11-27", "expense", 100000, "Investment", "Databank MFund"), row("4", "2026-11-27", "income", 850000, "Salary", "Salary · Acme Ltd"), row("5", "2026-11-26", "expense", 20000, "Utilities", "ECG prepaid"), row("6", "2026-11-25", "expense", 8500, "Eating out", "Chop Bar Osu")]}
        investments={state === "investor" ? {
          totalGhs: 46210, investedGhs: 40000, gainGhs: 6210, thisMonthGhs: 1000,
          items: [
            { id: "t", name: "Treasury bills", detail: "91-day · Government of Ghana", valueGhs: 20600, gainGhs: 1600 },
            { id: "d", name: "Databank MFund", detail: "Unit trust", valueGhs: 15340, gainGhs: 2340 },
            { id: "m", name: "MTN Ghana", detail: "GSE · 4,100 shares", valueGhs: 10270, gainGhs: 2270 },
          ],
        } : null}
        hasPayments={state === "started" || !fresh}
        steps={setupSteps({ rows: state === "started" ? [{ type: "income" }] : fresh ? [] : [{ type: "income" }, { type: "expense" }], budgetCount: setUp ? 4 : fresh ? 0 : 3 })}
      />
    </AppShell>
  );
}

const tracked: TrackedCard[] = [
  { category: "Food", spentMinor: 148000, offerMinor: 150000, offerShown: true },
  { category: "Rent & home", spentMinor: 220000, offerMinor: null, offerShown: false },
  { category: "Transport", spentMinor: 62000, offerMinor: null, offerShown: false },
];

/** Picked at onboarding, no limits yet: each category shows what went on it, and Food has enough spending for an offer. */
function Tracking() {
  const months = ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  return (
    <HomeScreen
      name="Ama"
      currency="GHS"
      today="2026-11-29"
      monthly={months.map((month, i) => (i < 10 ? { month, income: 0, spent: 0 } : { month, income: i === 11 ? 980000 : 900000, spent: i === 11 ? 430000 : 120000 }))}
      monthCategories={{ "2026-11": [{ category: "Rent & home", minor: 220000 }, { category: "Food", minor: 148000 }, { category: "Transport", minor: 62000 }] }}
      budgets={[]}
      tracked={tracked}
      recent={[row("1", "2026-11-29", "expense", 34260, "Food", "Melcom Groceries"), row("2", "2026-11-29", "expense", 4800, "Transport", "Bolt"), row("4", "2026-11-27", "income", 850000, "Salary", "Salary · Acme Ltd"), row("5", "2026-11-26", "expense", 20000, "Food", "Shoprite")]}
      investments={null}
      hasPayments
      steps={[]}
    />
  );
}
