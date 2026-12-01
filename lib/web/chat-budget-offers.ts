import type { StudioSettings, UserProfile } from "@/lib/config";
import type { MessageLog } from "@/lib/accounts/messages";
import { DatabaseError } from "@/lib/errors";
import { OFFER_MIN_DAYS, OFFER_MIN_SPENDS, OFFER_QUIET_DAYS, OFFER_WINDOW_DAYS, offerResting, offerText, trackedCards, type TrackedCard } from "@/lib/finance/budget-offer";
import { zonedYmd } from "@/lib/finance/dates";
import { createSupabaseFinanceStore } from "@/lib/supabase/finance-store";
import { createSupabaseTrackedStore, type TrackedStore } from "@/lib/finance/tracked-store";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import { readDurableTracked } from "@/lib/web/durable-tracked";
import { loadLedgerSnapshot } from "@/lib/web/ledger";

/**
 * A cheap first look, straight from the saved rows: tracked categories with no
 * chat offer yet, no limit this month, no recent "not now", and roughly enough
 * spending. Only these get the exact figure from the books.
 */
const CANDIDATES_SQL = `select t.category from public.tracked_categories t
  where t.owner_id=$1::uuid and t.offer_shown_at is null
    and (t.offer_dismissed_at is null or t.offer_dismissed_at <= $3::timestamptz)
    and not exists (select 1 from public.budgets b where b.owner_id=$1::uuid and b.period=$4::text and b.category=t.category)
    and (select min(x.transaction_date) from public.transactions x where x.owner_id=$1::uuid and x.status='active') <= $2::date - $5::integer
    and (select count(*) from public.transactions x where x.owner_id=$1::uuid and x.status='active' and x.type='expense'
           and x.category=t.category and x.transaction_date > $2::date - $6::integer) >= $7::integer
  order by t.category`;

export type OfferDeps = {
  candidates(ownerId: string, today: string, now: Date): Promise<string[]>;
  cards(today: string): Promise<TrackedCard[]>;
  tracked: TrackedStore;
  log: MessageLog;
};

/**
 * Posts Alfred's one chat offer for each tracked category that has just earned
 * one: "You spend about PLN 240 a month on Food. Make that your budget?". Each
 * category is offered in chat once, ever; the card keeps its own line until
 * it's set or put off.
 */
export async function postBudgetOffers(profile: UserProfile, deps: OfferDeps, now = new Date()): Promise<number> {
  const today = zonedYmd(now, profile.timezone);
  const candidates = new Set(await deps.candidates(profile.profileId, today, now));
  if (!candidates.size) return 0;
  const ready = (await deps.cards(today)).filter((card) => card.offerMinor && !card.offerShown && candidates.has(card.category));
  if (!ready.length) return 0;
  const claimed = new Set(await deps.tracked.claimChatOffers(profile.profileId, ready.map((card) => card.category), now));
  let posted = 0;
  for (const card of ready) {
    if (!claimed.has(card.category) || !card.offerMinor) continue;
    await deps.log.append({
      ownerId: profile.profileId,
      role: "assistant",
      channel: "web",
      body: offerText(card.category, card.offerMinor, profile.currency),
      intent: "budget_offer",
      clientId: `budget_offer_${card.category.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 60)}`,
      budgetOffer: { category: card.category, minor: card.offerMinor, currency: profile.currency },
    });
    posted += 1;
  }
  return posted;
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
        const rows = await query<{ category: string }>(settings.supabase, CANDIDATES_SQL, [ownerId, today, quiet, today.slice(0, 7), OFFER_MIN_DAYS, OFFER_WINDOW_DAYS, OFFER_MIN_SPENDS]);
        return rows.map((row) => row.category);
      } catch (error) {
        // Before the migration runs there's nothing tracked to offer for.
        if ((error instanceof DatabaseError ? error.sqlState : (error as { code?: unknown } | null)?.code) === "42P01") return [];
        throw error;
      }
    },
    async cards(today) {
      const list = await tracked.list(profile.profileId);
      if (!list.length) return [];
      const durable = await readDurableTracked(settings.supabase, profile, today, list.map((item) => item.category));
      if (durable) {
        const budgets = await createSupabaseFinanceStore(settings.supabase).listBudgets(profile.profileId);
        const limited = new Set(budgets.filter((budget) => budget.period === today.slice(0, 7) && budget.currency === profile.currency).map((budget) => budget.category));
        return trackedCards({ tracked: list, rows: durable.data.rows, limited, currency: profile.currency, today, firstDate: durable.data.first });
      }
      return (await loadLedgerSnapshot(profile, settings, { receipts: false })).ledger.tracked ?? [];
    },
  };
}

/** For the chat read: never lets an offer problem keep the conversation from loading. */
export async function postBudgetOffersSafely(profile: UserProfile, settings: StudioSettings, log: MessageLog): Promise<void> {
  await postBudgetOffers(profile, budgetOfferDeps(profile, settings, log)).catch((error) => logError("budget_offer_post", error));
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
