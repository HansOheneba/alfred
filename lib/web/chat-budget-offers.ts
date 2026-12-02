import type { StudioSettings, UserProfile } from "@/lib/config";
import type { MessageLog } from "@/lib/accounts/messages";
import { DatabaseError } from "@/lib/errors";
import { NOT_SUGGESTED, OFFER_ENOUGH_SPENDS, OFFER_MIN_DAYS, OFFER_MIN_SPENDS, OFFER_QUIET_DAYS, OFFER_WINDOW_DAYS, offerResting, suggestable, suggestionText, trackedCards, type TrackedCard } from "@/lib/finance/budget-offer";
import { zonedYmd } from "@/lib/finance/dates";
import { createSupabaseFinanceStore } from "@/lib/supabase/finance-store";
import { createSupabaseTrackedStore, type TrackedStore } from "@/lib/finance/tracked-store";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import { readDurableTracked } from "@/lib/web/durable-tracked";
import { loadLedgerSnapshot } from "@/lib/web/ledger";

/**
 * A cheap first look, straight from the saved rows: spending categories with enough payments for a
 * suggestion. After about a week of logging, three spends in a category are enough; before that it
 * takes five. Categories with a budget this month, an unanswered offer, or a "not now" in the last
 * 30 days are left out. The category with the most payments comes first.
 */
export const CANDIDATES_SQL = `with spends as (
    select x.category, count(*) as entries
      from public.transactions x
     where x.owner_id=$1::uuid and x.status='active' and x.type='expense' and x.amount > 0 and x.currency=$10::text
       and x.transaction_date > $2::date - $6::integer and x.transaction_date <= $2::date
     group by x.category
  ), started as (
    select min(x.transaction_date) as first from public.transactions x where x.owner_id=$1::uuid and x.status='active'
  )
  select s.category from spends s cross join started
   where (s.entries >= $8::integer or (s.entries >= $7::integer and started.first <= $2::date - $5::integer))
     and not (s.category = any($9::text[]))
     and not exists (select 1 from public.budgets b where b.owner_id=$1::uuid and b.period=$4::text and b.category=s.category)
     and not exists (select 1 from public.tracked_categories t where t.owner_id=$1::uuid and t.category=s.category
           and (t.offer_dismissed_at > $3::timestamptz
             or (t.offer_shown_at is not null and (t.offer_dismissed_at is null or t.offer_dismissed_at < t.offer_shown_at))))
   order by s.entries desc, s.category`;

export type OfferDeps = {
  candidates(ownerId: string, today: string, now: Date): Promise<string[]>;
  /** Cards for every watched category, the ones Alfred noticed on its own included. */
  cards(today: string): Promise<TrackedCard[]>;
  tracked: TrackedStore;
  log: MessageLog;
};

/**
 * Posts Alfred's budget suggestion for one category that has just earned it: "You've spent GH₵850
 * on food this week. Want a monthly food budget of GH₵3,500?". One suggestion at a time, so chat
 * never opens on a stack of them. A category they said not now to isn't suggested again for 30 days,
 * and one they haven't answered isn't repeated.
 */
export async function postBudgetOffers(profile: UserProfile, deps: OfferDeps, now = new Date()): Promise<number> {
  const today = zonedYmd(now, profile.timezone);
  const candidates = (await deps.candidates(profile.profileId, today, now)).filter(suggestable);
  if (!candidates.length) return 0;
  // A category nobody picked to keep track of gets a row of its own first: that is where the offer's state lives.
  await deps.tracked.suggest(profile.profileId, candidates, now);
  const cards = new Map((await deps.cards(today)).map((card) => [card.category, card]));
  const card = candidates.map((category) => cards.get(category)).find((item) => item?.offerMinor);
  if (!card?.offerMinor) return 0;
  const claimed = await deps.tracked.claimChatOffers(profile.profileId, [card.category], now);
  if (!claimed.includes(card.category)) return 0;
  await deps.log.append({
    ownerId: profile.profileId,
    role: "assistant",
    channel: "web",
    body: suggestionText(card.category, card.offerMinor, profile.currency, card.weekMinor),
    intent: "budget_offer",
    // One message per offer: the day keeps a later offer for the same category from being taken for this one.
    clientId: `budget_offer_${card.category.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 50)}_${today.replace(/-/g, "")}`,
    budgetOffer: { category: card.category, minor: card.offerMinor, currency: profile.currency },
  });
  return 1;
}

/** The real dependencies: the saved rows for the first look, the durable display or full books for the figure. */
export function budgetOfferDeps(profile: UserProfile, settings: StudioSettings, log: MessageLog): OfferDeps {
  const tracked = createSupabaseTrackedStore(settings.supabase);
  return {
    tracked,
    log,
    async candidates(ownerId, today, now) {
      const quiet = new Date(now.getTime() - OFFER_QUIET_DAYS * 86_400_000).toISOString();
      try {
        const rows = await query<{ category: string }>(settings.supabase, CANDIDATES_SQL, [ownerId, today, quiet, today.slice(0, 7), OFFER_MIN_DAYS, OFFER_WINDOW_DAYS, OFFER_MIN_SPENDS, OFFER_ENOUGH_SPENDS, NOT_SUGGESTED, profile.currency]);
        return rows.map((row) => row.category);
      } catch (error) {
        // Before the migration runs there's nowhere to keep an offer.
        if ((error instanceof DatabaseError ? error.sqlState : (error as { code?: unknown } | null)?.code) === "42P01") return [];
        throw error;
      }
    },
    async cards(today) {
      const list = await tracked.list(profile.profileId);
      if (!list.length) return [];
      const budgets = await createSupabaseFinanceStore(settings.supabase).listBudgets(profile.profileId);
      const limited = new Set(budgets.filter((budget) => budget.period === today.slice(0, 7) && budget.currency === profile.currency).map((budget) => budget.category));
      const durable = await readDurableTracked(settings.supabase, profile, today, list.map((item) => item.category));
      if (durable) return trackedCards({ tracked: list, rows: durable.data.rows, limited, currency: profile.currency, today, firstDate: durable.data.first });
      const { ledger } = await loadLedgerSnapshot(profile, settings, { receipts: false });
      return trackedCards({ tracked: list, rows: ledger.rows, limited, currency: profile.currency, today });
    },
  };
}

/** For the chat read: never lets an offer problem keep the conversation from loading. Says how many it posted. */
export async function postBudgetOffersSafely(profile: UserProfile, settings: StudioSettings, log: MessageLog): Promise<number> {
  return postBudgetOffers(profile, budgetOfferDeps(profile, settings, log)).catch((error) => (logError("budget_offer_post", error), 0));
}

/**
 * Which offers in the history can still be acted on: the category is still
 * tracked with no limit this month, and they haven't said not now lately.
 */
export async function openBudgetOffers(profile: UserProfile, settings: StudioSettings, history: { id: string; budgetOffer?: { category: string } }[], now = new Date()): Promise<Set<string>> {
  const offers = history.filter((message) => message.budgetOffer);
  if (!offers.length) return new Set();
  const today = zonedYmd(now, profile.timezone);
  const [tracked, budgets] = await Promise.all([
    createSupabaseTrackedStore(settings.supabase).list(profile.profileId),
    createSupabaseFinanceStore(settings.supabase).listBudgets(profile.profileId),
  ]);
  const limited = new Set(budgets.filter((budget) => budget.period === today.slice(0, 7)).map((budget) => budget.category));
  const open = new Set(tracked.filter((item) => !limited.has(item.category) && !offerResting(item.offerDismissedAt, today)).map((item) => item.category));
  return new Set(offers.filter((message) => open.has(message.budgetOffer!.category)).map((message) => message.id));
}
