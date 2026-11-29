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
import { ActivitySwitch, type ActivityView } from "./activity-switch";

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
  const view: ActivityView = investing && asked === "investments" ? "investments" : "payments";
  const shell = (body: React.ReactNode) => (
    <AppShell current="activity" ownerId={account.userId} name={name}>
      {investing ? <ActivitySwitch view={view} /> : null}
      {body}
    </AppShell>
  );
  const problem = (message: string, retry: string) => shell(<div className="alfred-ui-dashboard text-sm text-muted" role="status"><p>{message}</p><a href={retry} className="mt-3 inline-flex underline">Try again</a></div>);

  if (view === "investments") {
    return (
      <Suspense fallback={shell(<InvestmentsSkeleton />)}>
        <Investments account={account} shell={shell} problem={problem} />
      </Suspense>
    );
  }

  let overview: Awaited<ReturnType<typeof loadOverview>>;
  try {
    overview = await loadOverview(account.profile, account.settings, { preset: "all", category: null, filters: parseOverviewTransactionFilters("") });
  } catch (error) {
    return problem(error instanceof DurableDisplayUpdating ? error.message : "Your payments could not be loaded. Try again shortly.", "/activity");
  }
  const thisMonth = overview.ledger.today.slice(0, 7);
  const month = overview.summary.monthly.find((item) => item.month === thisMonth) ?? { income: 0, spent: 0 };
  return shell(
    <ActivityScreen
      currency={account.profile.currency}
      today={overview.ledger.today}
      month={{ income: month.income, spent: month.spent }}
      firstPage={overview.firstPage}
    />,
  );
}

type Ready = Extract<Awaited<ReturnType<typeof signedInAccount>>, { kind: "ready" }>;

async function Investments({ account, shell, problem }: { account: Ready; shell: (body: React.ReactNode) => React.ReactNode; problem: (message: string, retry: string) => React.ReactNode }) {
  let data: Awaited<ReturnType<typeof loadInvestmentsData>>;
  try {
    data = await loadInvestmentsData(account.profile, account.settings);
  } catch (error) {
    return problem(error instanceof Error ? error.message : "Alfred could not load your investments.", "/activity?view=investments");
  }
  return shell(<InvestmentsClient initial={data} />);
}
