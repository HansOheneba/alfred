import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { BudgetsSkeleton } from "@/app/components/tab-skeletons";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";
import { parseOverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { loadOverview } from "@/lib/web/overview";
import { BudgetsScreen } from "./budgets";

export default function BudgetsPage({ searchParams }: { searchParams: Promise<{ new?: string | string[]; category?: string | string[]; amount?: string | string[] }> }) {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  return (
    <Suspense fallback={<AppShell current="budgets" name=""><BudgetsSkeleton /></AppShell>}>
      <Budgets searchParams={searchParams} />
    </Suspense>
  );
}

async function Budgets({ searchParams }: { searchParams: Promise<{ new?: string | string[]; category?: string | string[]; amount?: string | string[] }> }) {
  const params = await searchParams;
  const startNew = params.new === "1";
  // From a limit offer's "Change" on Home: the category, and the offered amount to start from.
  const startCategory = typeof params.category === "string" ? params.category.trim().slice(0, 40) : "";
  const startUnits = typeof params.amount === "string" && /^\d{1,12}$/.test(params.amount) ? Number(params.amount) : 0;
  const start = startNew && startCategory && startUnits > 0 ? { category: startCategory, minor: startUnits * 100 } : undefined;
  const account = await signedInAccount();
  if (account.kind === "signed-out") redirect("/");
  if (account.kind === "error") {
    return <AppShell current="budgets" name=""><p className="alfred-ui-dashboard text-sm text-danger" role="alert">{account.message}</p></AppShell>;
  }
  const name = account.profile.preferredName.trim();
  let overview: Awaited<ReturnType<typeof loadOverview>>;
  try {
    overview = await loadOverview(account.profile, account.settings, { preset: "all", category: null, filters: parseOverviewTransactionFilters("") });
  } catch (error) {
    const message = error instanceof DurableDisplayUpdating ? error.message : "Your budgets could not be loaded. Try again shortly.";
    return <AppShell current="budgets" ownerId={account.userId} name={name}><div className="alfred-ui-dashboard text-sm text-muted" role="status"><p>{message}</p><a href="/budgets" className="mt-3 inline-flex underline">Try again</a></div></AppShell>;
  }
  return (
    <AppShell current="budgets" ownerId={account.userId} name={name}>
      <BudgetsScreen
        currency={account.profile.currency}
        today={overview.ledger.today}
        budgets={overview.ledger.budgets}
        used={overview.firstPage.categories}
        startNew={startNew}
        start={start}
        tracked={overview.ledger.tracked ?? []}
      />
    </AppShell>
  );
}
