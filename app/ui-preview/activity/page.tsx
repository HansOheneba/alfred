import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActivityScreen } from "@/app/activity/activity";
import { ActivityTabs } from "@/app/activity/activity-switch";
import { InvestmentsClient } from "@/app/investments/investments-client";
import { studyInvestments } from "@/app/ui-preview/invest/study-investments";
import { AppShell } from "@/app/components/app-shell";
import type { LedgerRow } from "@/lib/finance/analytics";
import { StudySearch } from "./study-search";

const row = (id: string, date: string, type: LedgerRow["type"], minor: number, category: string, description: string, paymentMethod: string): LedgerRow =>
  ({ id, date, type, minor, amount: (minor / 100).toFixed(2), currency: "GHS", category, description, paymentMethod });
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Activity with the design's made-up payments, for checking it without signing in. Never in a production build. */
export default function ActivityStudy({ searchParams }: { searchParams: Promise<{ state?: string; view?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ state?: string; view?: string }> }) {
  const { state, view } = await searchParams;
  const fresh = state === "new";
  const rows = fresh ? [] : [
    row(uuid(1), "2026-11-29", "expense", 34260, "Groceries", "Melcom Groceries", "MoMo"),
    row(uuid(2), "2026-11-29", "expense", 4800, "Transport", "Bolt", "MoMo"),
    row(uuid(3), "2026-11-28", "income", 850000, "Salary", "Salary · Acme Ltd", "Bank"),
    row(uuid(4), "2026-11-28", "expense", 9600, "Eating out", "Chop Bar Osu", "MoMo"),
    row(uuid(5), "2026-11-26", "expense", 20000, "Utilities", "ECG prepaid", "MoMo"),
    row(uuid(6), "2026-11-26", "expense", 5000, "Haircuts", "Kofi’s Barbershop", "Cash"),
    row("accounting:bank-7", "2026-11-25", "expense", 3600, "Transport", "Bolt", "Bank"),
  ];
  return (
    <AppShell current="activity" name="Ama">
      <ActivityTabs
        initial={view === "investments" ? "investments" : "payments"}
        investments={<InvestmentsClient initial={studyInvestments(fresh)} />}
        payments={<StudySearch rows={rows} currency="GHS"><ActivityScreen
        currency="GHS"
        today="2026-11-29"
        month={fresh ? { income: 0, spent: 0 } : { income: 980000, spent: 624000 }}
        months={fresh ? [] : [{ month: "2026-10", income: 850000, spent: 590000 }, { month: "2026-11", income: 980000, spent: 624000 }]}
        where={fresh ? {} : { "2026-11": [{ category: "Rent", minor: 220000 }, { category: "Groceries", minor: 148000 }, { category: "Utilities", minor: 65000 }, { category: "Transport", minor: 62000 }, { category: "Eating out", minor: 41000 }, { category: "Haircuts", minor: 50000 }, { category: "Data & airtime", minor: 38000 }] }}
        firstPage={{ rows, total: rows.length, nextCursor: null, version: "study", queryKey: "study", categories: [...new Set(rows.map((item) => item.category))].sort(), methods: ["Bank", "Cash", "MoMo"] }}
      /></StudySearch>}
      />
    </AppShell>
  );
}
