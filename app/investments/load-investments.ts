import type { InvestmentsData } from "@/app/investments/investments-client";
import type { UserProfile, StudioSettings } from "@/lib/config";
import { zonedYmd } from "@/lib/finance/dates";
import { loadPortfolioDetails } from "@/lib/investments/actions";
import { putInHistory } from "@/lib/investments/put-in-history";
import { createSupabaseInvestmentStore } from "@/lib/investments/store";
import { loadIncludedAccountCash } from "@/lib/web/included-account-cash";
import { ratesInto } from "@/lib/money/convert";
import { perGhsIn } from "@/lib/investments/shown-currency";

/** Slow remote quotes must not hold this read-only page behind their full retry chain. */
const MISSING_PRICE_WAIT_MS = 2000;

/** What the Investments side of Activity shows. */
export async function loadInvestmentsData(profile: UserProfile, settings: StudioSettings): Promise<InvestmentsData> {
  const ownerId = profile.profileId;
  const store = createSupabaseInvestmentStore(settings.supabase);
  const today = zonedYmd(new Date(), profile.timezone);
  const [{ portfolio, contributions }, cash] = await Promise.all([
    loadPortfolioDetails(store, ownerId, today, { fetchMissing: true, missingPriceBudgetMs: MISSING_PRICE_WAIT_MS }),
    loadIncludedAccountCash(settings.supabase, ownerId, profile.currency),
  ]);
  const names = new Map(portfolio.items.map((item) => [item.investment.id, item.investment.name]));
  const history = putInHistory(contributions.filter((item) => names.has(item.investmentId)), { today, investedGhs: portfolio.investedGhs, usdGhs: portfolio.usdGhs });
  // Totals show in their currency; without a rate today they stay in cedis.
  const perGhs = portfolio.items.length ? await perGhsIn(profile.currency, portfolio.usdGhs, (target, sources) => ratesInto(target, sources)) : 1;
  return {
    perGhs,
    portfolio,
    cash,
    today,
    currency: profile.currency,
    history: history.months,
    thisMonthGhs: history.thisMonthGhs,
    timeZone: profile.timezone,
    contributions: contributions
      .filter((item) => names.has(item.investmentId))
      .slice(-12)
      .reverse()
      .map((item) => ({ ...item, investment: names.get(item.investmentId)! })),
  };
}
