import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { PaymentsSkeleton } from "@/app/components/tab-skeletons";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { createSupabaseBankStore } from "@/lib/bank/store";
import { DurableDisplayUpdating } from "@/lib/finance/accounting/durable-read";
import { paymentTargetId } from "@/lib/notifications/payment-target";
import { parseOverviewTransactionFilters } from "@/lib/web/activity-handoff";
import { loadOverview } from "@/lib/web/overview";
import { ActivityScreen } from "./activity";


type ActivitySearchParams = Promise<{ payment?: string | string[] }>;

export default function ActivityPage({ searchParams }: { searchParams: ActivitySearchParams }) {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  return (
    <Suspense fallback={<AppShell current="activity" name=""><PaymentsSkeleton /></AppShell>}>
      <Activity searchParams={searchParams} />
    </Suspense>
  );
}

async function Activity({ searchParams }: { searchParams: ActivitySearchParams }) {
  const account = await signedInAccount();
  if (account.kind === "signed-out") redirect("/");
  if (account.kind === "error") {
    return <AppShell current="activity" name=""><p className="alfred-ui-dashboard text-sm text-danger" role="alert">{account.message}</p></AppShell>;
  }
  const name = account.profile.preferredName.trim();
  return (
    <AppShell current="activity" ownerId={account.userId} name={name}>
      <Suspense fallback={<PaymentsSkeleton />}><Payments account={account} searchParams={searchParams} /></Suspense>
    </AppShell>
  );
}

type Ready = Extract<Awaited<ReturnType<typeof signedInAccount>>, { kind: "ready" }>;

const Problem = ({ message, retry }: { message: string; retry: string }) => (
  <div className="alfred-ui-dashboard text-sm text-muted" role="status"><p>{message}</p><a href={retry} className="mt-3 inline-flex underline">Try again</a></div>
);

/** A notification about a logged payment names its text; the payment it logged opens on arrival. */
async function openedPayment(account: Ready, searchParams: ActivitySearchParams): Promise<string | null> {
  const { payment } = await searchParams;
  const messageId = paymentTargetId(Array.isArray(payment) ? payment[0] : payment);
  if (!messageId) return null;
  const message = await createSupabaseBankStore(account.settings.supabase).getMessage(account.profile.profileId, messageId).catch(() => null);
  return message?.transactionId ?? null;
}

async function Payments({ account, searchParams }: { account: Ready; searchParams: ActivitySearchParams }) {
  const openId = await openedPayment(account, searchParams);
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
      openId={openId}
    />
  );
}

