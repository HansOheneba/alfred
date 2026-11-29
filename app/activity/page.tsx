import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { DashboardSkeleton } from "@/app/components/page-skeletons";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";
import { parseOverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { loadOverview } from "@/lib/web/overview";
import { ActivityScreen } from "./activity";

export default function ActivityPage() {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  return (
    <Suspense fallback={<AppShell current="activity" name=""><DashboardSkeleton /></AppShell>}>
      <Activity />
    </Suspense>
  );
}

async function Activity() {
  const account = await signedInAccount();
  if (account.kind === "signed-out") redirect("/");
  if (account.kind === "error") {
    return <AppShell current="activity" name=""><p className="alfred-ui-dashboard text-sm text-danger" role="alert">{account.message}</p></AppShell>;
  }
  const name = account.profile.preferredName.trim();
  let overview: Awaited<ReturnType<typeof loadOverview>>;
  try {
    overview = await loadOverview(account.profile, account.settings, { preset: "all", category: null, filters: parseOverviewTransactionFilters("") });
  } catch (error) {
    const message = error instanceof DurableDisplayUpdating ? error.message : "Your payments could not be loaded. Try again shortly.";
    return <AppShell current="activity" ownerId={account.userId} name={name}><div className="alfred-ui-dashboard text-sm text-muted" role="status"><p>{message}</p><a href="/activity" className="mt-3 inline-flex underline">Try again</a></div></AppShell>;
  }
  const thisMonth = overview.ledger.today.slice(0, 7);
  const month = overview.summary.monthly.find((item) => item.month === thisMonth) ?? { income: 0, spent: 0 };
  return (
    <AppShell current="activity" ownerId={account.userId} name={name}>
      <ActivityScreen
        currency={account.profile.currency}
        today={overview.ledger.today}
        month={{ income: month.income, spent: month.spent }}
        firstPage={overview.firstPage}
      />
    </AppShell>
  );
}
