import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActivitySwitch } from "@/app/activity/activity-switch";
import { AppShell } from "@/app/components/app-shell";
import { InvestmentsClient } from "@/app/investments/investments-client";
import { includedAccountCash } from "@/lib/finance/accounting/cash-summary";
import { putInHistory } from "@/lib/investments/put-in-history";
import type { Contribution, Investment } from "@/lib/investments/store";
import { valuePortfolio } from "@/lib/investments/value";

const TODAY = "2026-11-29";
const base = { ownerId: "study", currency: "GHS", principal: null, rate: null, startedOn: null, maturesOn: null, remindedAt: null, payeeKey: null, status: "active" } as const;
const investments: Investment[] = [
  { ...base, id: "tbill", name: "Treasury bills", kind: "tbill", provider: "91-day · Government of Ghana", investedBefore: "0.00", principal: "19000.00", rate: 25, startedOn: "2026-09-14", maturesOn: "2026-12-14" },
  { ...base, id: "fund", name: "Databank MFund", kind: "mutual_fund", provider: "Databank", investedBefore: "8000.00" },
  { ...base, id: "mtn", name: "MTN Ghana", kind: "gse_stocks", provider: "GSE", investedBefore: "8000.00" },
];
const put = (id: string, investmentId: string, occurredOn: string, amount: string): Contribution => ({ id, investmentId, occurredOn, amount, currency: "GHS", bankMessageId: null, note: "" });
const contributions = [put("c1", "tbill", "2026-07-02", "3000.00"), put("c2", "tbill", "2026-08-02", "4000.00"), put("c3", "tbill", "2026-09-02", "5000.00"), put("c4", "tbill", "2026-10-02", "6000.00"), put("c5", "tbill", "2026-11-02", "1000.00"), put("c6", "fund", "2026-06-15", "5000.00")];

/** Invest with the design's made-up investments, for checking it without signing in. Never in a production build. */
export default function InvestStudy({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const fresh = (await searchParams).state === "new";
  const portfolio = valuePortfolio({
    investments: fresh ? [] : investments,
    holdings: [],
    values: fresh ? [] : [{ investmentId: "fund", value: "15340.00", asOf: "2026-11-28T00:00:00.000Z", source: "reported" }, { investmentId: "mtn", value: "10270.00", asOf: "2026-11-28T00:00:00.000Z", source: "reported" }],
    contributions: fresh ? [] : contributions,
    prices: [],
    today: TODAY,
  });
  const history = putInHistory(fresh ? [] : contributions, { today: TODAY, investedGhs: portfolio.investedGhs, usdGhs: portfolio.usdGhs });
  return (
    <AppShell current="activity" name="Ama">
      <ActivitySwitch view="investments" payments="/ui-preview/activity" investments="/ui-preview/invest" />
      <InvestmentsClient initial={{ portfolio, cash: includedAccountCash(null, "GHS"), contributions: [], history: history.months, thisMonthGhs: history.thisMonthGhs, today: TODAY, currency: "GHS" }} />
    </AppShell>
  );
}
