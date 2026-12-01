import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { HomeScreen, type HomeInvestments } from "@/app/dashboard/home";
import { portfolioIn } from "@/lib/investments/shown-currency";
import { HomeSkeleton } from "@/app/dashboard/home-skeleton";
import { describe } from "@/app/investments/describe";
import { loadInvestmentsData } from "@/app/investments/load-investments";
import { showsInvesting } from "@/lib/onboarding/answers";
import { loadOnboardingStatus } from "@/lib/onboarding/store";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { loadOverview } from "@/lib/web/overview";
import { setupRows, setupSteps } from "@/lib/web/home-setup";
import { parseOverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";

type DashboardSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function DashboardPage({ searchParams }: { searchParams?: DashboardSearchParams } = {}) {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;

  return (
    <Suspense
      fallback={
        <AppShell current="dashboard" name="">
          <HomeSkeleton />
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
        tracked={overview.ledger.tracked ?? []}
        steps={setupSteps({ rows: setupRows(overview.summary.monthly, overview.firstPage.rows), budgetCount: overview.ledger.budgets.length + (overview.ledger.tracked?.length ?? 0) })}
      />
    </AppShell>
  );
}

type Ready = Extract<Awaited<ReturnType<typeof signedInAccount>>, { kind: "ready" }>;

async function loadHomeInvestments(account: Ready): Promise<HomeInvestments | null> {
  const status = await loadOnboardingStatus(account.settings.supabase, account.userId);
  if (!showsInvesting(status.investChoice)) return null;
  const { portfolio: saved, thisMonthGhs, perGhs } = await loadInvestmentsData(account.profile, account.settings);
  if (!saved.items.length) return null;
  // Shown in their own currency at today's rate, like the Investments page; cedis when there's no rate today.
  const rate = perGhs ?? null;
  const portfolio = rate === null ? saved : portfolioIn(saved, rate);
  return {
    currency: rate === null ? "GHS" : account.profile.currency,
    totalGhs: portfolio.totalGhs,
    investedGhs: portfolio.investedGhs,
    gainGhs: portfolio.gainGhs,
    thisMonthGhs: (thisMonthGhs ?? 0) * (rate ?? 1),
    items: portfolio.items.map((item) => ({ id: item.investment.id, name: item.investment.name, detail: describe(item), valueGhs: item.valueGhs, gainGhs: item.gainGhs })),
  };
}
