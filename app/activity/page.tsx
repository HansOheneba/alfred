import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { DashboardSkeleton, InvestmentsSkeleton } from "@/app/components/page-skeletons";
import { InvestmentsClient } from "@/app/investments/investments-client";
import { loadInvestmentsData } from "@/app/investments/load-investments";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";
import { showsInvesting } from "@/lib/onboarding/answers";
import { loadOnboardingStatus } from "@/lib/onboarding/store";
import { parseOverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { loadOverview } from "@/lib/web/overview";
import { ActivityScreen } from "./activity";
import { ActivityTabs } from "./activity-switch";

type Search = Promise<{ view?: string }>;

export default function ActivityPage({ searchParams }: { searchParams: Search }) {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  return (
    <Suspense fallback={<AppShell current="activity" name=""><DashboardSkeleton /></AppShell>}>
      <Activity searchParams={searchParams} />
    </Suspense>
  );
}

async function Activity({ searchParams }: { searchParams: Search }) {
  const account = await signedInAccount();
  if (account.kind === "signed-out") redirect("/");
  if (account.kind === "error") {
    return <AppShell current="activity" name=""><p className="alfred-ui-dashboard text-sm text-danger" role="alert">{account.message}</p></AppShell>;
  }
  const name = account.profile.preferredName.trim();
  // People who said they don't invest only ever see their payments.
  const [{ view: asked }, investing] = await Promise.all([
    searchParams,
    loadOnboardingStatus(account.settings.supabase, account.userId).then((status) => showsInvesting(status.investChoice), () => true),
  ]);
  const payments = <Suspense fallback={<DashboardSkeleton />}><Payments account={account} /></Suspense>;
  return (
    <AppShell current="activity" ownerId={account.userId} name={name}>
      {investing ? (
        // Both sides stream in together, so switching never waits on a page load.
        <ActivityTabs
          initial={asked === "investments" ? "investments" : "payments"}
          payments={payments}
          investments={<Suspense fallback={<InvestmentsSkeleton />}><Investments account={account} /></Suspense>}
        />
      ) : payments}
    </AppShell>
  );
}

type Ready = Extract<Awaited<ReturnType<typeof signedInAccount>>, { kind: "ready" }>;

const Problem = ({ message, retry }: { message: string; retry: string }) => (
  <div className="alfred-ui-dashboard text-sm text-muted" role="status"><p>{message}</p><a href={retry} className="mt-3 inline-flex underline">Try again</a></div>
);

async function Payments({ account }: { account: Ready }) {
  let overview: Awaited<ReturnType<typeof loadOverview>>;
  try {
    overview = await loadOverview(account.profile, account.settings, { preset: "all", category: null, filters: parseOverviewTransactionFilters("") });
  } catch (error) {
    return <Problem message={error instanceof DurableDisplayUpdating ? error.message : "Your payments could not be loaded. Try again shortly."} retry="/activity" />;
  }
  const thisMonth = overview.ledger.today.slice(0, 7);
  const month = overview.summary.monthly.find((item) => item.month === thisMonth) ?? { income: 0, spent: 0 };
  return (
    <ActivityScreen
      currency={account.profile.currency}
      today={overview.ledger.today}
      month={{ income: month.income, spent: month.spent }}
      months={overview.summary.monthly.map((item) => ({ month: item.month, income: item.income, spent: item.spent }))}
      where={overview.summary.monthCategories}
      firstPage={overview.firstPage}
    />
  );
}

async function Investments({ account }: { account: Ready }) {
  let data: Awaited<ReturnType<typeof loadInvestmentsData>>;
  try {
    data = await loadInvestmentsData(account.profile, account.settings);
  } catch (error) {
    return <Problem message={error instanceof Error ? error.message : "Alfred could not load your investments."} retry="/activity?view=investments" />;
  }
  return <InvestmentsClient initial={data} />;
}
