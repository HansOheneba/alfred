import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { PaymentsSkeleton } from "@/app/components/tab-skeletons";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";
import { parseOverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { loadOverview } from "@/lib/web/overview";
import { ActivityScreen } from "./activity";


export default function ActivityPage() {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  return (
    <Suspense fallback={<AppShell current="activity" name=""><PaymentsSkeleton /></AppShell>}>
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
  return (
    <AppShell current="activity" ownerId={account.userId} name={name}>
      <Suspense fallback={<PaymentsSkeleton />}><Payments account={account} /></Suspense>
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
      months={overview.summary.monthly.map((item) => ({ month: item.month, income: item.income, spent: item.spent, aside: item.aside }))}
      where={overview.summary.monthCategories}
      firstPage={overview.firstPage}
    />
  );
}

