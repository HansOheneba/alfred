import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { DashboardSkeleton } from "@/app/components/page-skeletons";
import { HomeScreen, type HomeInvestments } from "@/app/dashboard/home";
import { describe } from "@/app/investments/describe";
import { loadInvestmentsData } from "@/app/investments/load-investments";
import { showsInvesting } from "@/lib/onboarding/answers";
import { loadOnboardingStatus } from "@/lib/onboarding/store";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { loadOverview } from "@/lib/web/overview";
import { parseOverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";

type DashboardSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function DashboardPage({ searchParams }: { searchParams?: DashboardSearchParams } = {}) {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;

  return (
    <Suspense
      fallback={
        <AppShell current="dashboard" name="">
          <DashboardSkeleton />
        </AppShell>
      }
    >
      <DashboardScreen searchParams={searchParams} />
    </Suspense>
  );
}

async function DashboardScreen({ searchParams }: { searchParams?: DashboardSearchParams }) {
  await searchParams;
  const account = await signedInAccount();
  if (account.kind === "signed-out") redirect("/");
  if (account.kind === "error") {
    return (
      <AppShell current="dashboard" name="">
        <p className="alfred-ui-dashboard text-sm text-danger" role="alert">
          {account.message}
        </p>
      </AppShell>
    );
  }

  const name = account.profile.preferredName.trim();
  // People who invest also see their investments; that read never holds up or breaks the rest of Home.
  const investments = loadHomeInvestments(account).catch(() => null);
  let overview: Awaited<ReturnType<typeof loadOverview>>;
  try {
    // Home shows the latest payments whatever the month, newest first.
    overview = await loadOverview(account.profile, account.settings, { preset: "all", category: null, filters: parseOverviewTransactionFilters("") });
  } catch (error) {
    if(error instanceof DurableDisplayUpdating)return <AppShell current="dashboard" ownerId={account.userId} name={name}><div className="alfred-ui-dashboard text-sm text-muted" role="status"><p>{error.message}</p><a href="/dashboard" className="mt-3 inline-flex underline">Try again</a></div></AppShell>;
    return (
      <AppShell current="dashboard" ownerId={account.userId} name={name}>
        <p className="alfred-ui-dashboard text-sm text-danger" role="alert">
          {error instanceof Error ? error.message : "Alfred could not load your finances."}
        </p>
      </AppShell>
    );
  }

  return (
    <AppShell current="dashboard" ownerId={account.userId} name={name}>
      <HomeScreen
        name={name}
        currency={account.profile.currency}
        today={overview.ledger.today}
        monthly={overview.summary.monthly}
        monthCategories={overview.summary.monthCategories}
        budgets={overview.ledger.budgets}
        recent={overview.firstPage.rows.slice(0, 6)}
        hasPayments={overview.summary.totalRowCount > 0}
        investments={await investments}
      />
    </AppShell>
  );
}

type Ready = Extract<Awaited<ReturnType<typeof signedInAccount>>, { kind: "ready" }>;

async function loadHomeInvestments(account: Ready): Promise<HomeInvestments | null> {
  const status = await loadOnboardingStatus(account.settings.supabase, account.userId);
  if (!showsInvesting(status.investChoice)) return null;
  const { portfolio, thisMonthGhs } = await loadInvestmentsData(account.profile, account.settings);
  if (!portfolio.items.length) return null;
  return {
    totalGhs: portfolio.totalGhs,
    investedGhs: portfolio.investedGhs,
    gainGhs: portfolio.gainGhs,
    thisMonthGhs: thisMonthGhs ?? 0,
    items: portfolio.items.map((item) => ({ id: item.investment.id, name: item.investment.name, detail: describe(item), valueGhs: item.valueGhs, gainGhs: item.gainGhs })),
  };
}
