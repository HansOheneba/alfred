import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { HomeScreen } from "@/app/dashboard/home";
import { HomeSkeleton } from "@/app/dashboard/home-skeleton";
import { SomethingNewOnHome } from "@/app/components/something-new";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { homeLoggingBanner } from "@/lib/bank/automated-logging-store";
import { loadOverview } from "@/lib/web/overview";
import { setupRows, setupSteps } from "@/lib/web/home-setup";
import { parseOverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";
import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { loadMilestones, loggedForYouToday } from "@/lib/milestones/store";
import type { MilestonesHome } from "@/app/dashboard/milestones-card";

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
  const loggingBanner = headers().then((request) => homeLoggingBanner(account.settings.supabase, account.userId, request.get("user-agent")));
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

  const milestones = await homeMilestones(account.settings.supabase, account.userId, account.profile.timezone);

  return (
    <AppShell current="dashboard" ownerId={account.userId} name={name}>
      <HomeScreen
        milestones={milestones}
        name={name}
        currency={account.profile.currency}
        today={overview.ledger.today}
        monthly={overview.summary.monthly}
        monthCategories={overview.summary.monthCategories}
        dayTotals={overview.summary.dayTotals}
        budgets={overview.ledger.budgets}
        recent={overview.firstPage.rows.filter(row => row.type !== "transfer").slice(0, 6)}
        hasPayments={overview.summary.totalRowCount > 0}
        tracked={overview.ledger.tracked ?? []}
        loggingBanner={await loggingBanner}
        steps={setupSteps({ rows: setupRows(overview.summary.monthly, overview.firstPage.rows), budgetCount: overview.ledger.budgets.length + (overview.ledger.tracked?.length ?? 0) })}
      />
      <SomethingNewOnHome />
    </AppShell>
  );
}

/** Milestones for Home, or nothing when they're switched off or can't be read; Home never waits on them failing. */
async function homeMilestones(settings: SupabaseSettings, ownerId: string, timezone: string): Promise<MilestonesHome | null> {
  const now = new Date();
  try {
    const [progress, loggedForYou] = await Promise.all([loadMilestones(settings, ownerId, timezone, now), loggedForYouToday(settings, ownerId, timezone, now)]);
    return progress ? { progress, loggedForYou } : null;
  } catch (error) {
    logError("milestones_home", error);
    return null;
  }
}
