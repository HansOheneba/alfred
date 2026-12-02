import type { SupabaseSettings } from "@/lib/config";
import { DatabaseError } from "@/lib/errors";
import { OFFER_QUIET_DAYS, type TrackedCategory } from "@/lib/finance/budget-offer";
import { query } from "@/lib/supabase/connection";

/** The categories someone keeps track of with no limit, and where the limit offer stands for each. */
export type TrackedStore = {
  list(ownerId: string): Promise<TrackedCategory[]>;
  /** "Not now": the offer stays away for 30 days. */
  dismiss(ownerId: string, category: string, at: Date): Promise<boolean>;
  /**
   * Claims the chat offer for each category; returns the ones claimed now. A category is offered when it
   * never was, or when they said not now to the last offer at least 30 days ago. An offer they haven't
   * answered is never repeated.
   */
  claimChatOffers(ownerId: string, categories: string[], at: Date): Promise<string[]>;
  /** Starts watching categories Alfred noticed on its own, for a suggestion in chat. They get no card. */
  suggest(ownerId: string, categories: string[], at: Date): Promise<void>;
  /** Stops keeping track of a category that was removed. */
  forget(ownerId: string, category: string): Promise<void>;
};

export class MemoryTrackedStore implements TrackedStore {
  items: (TrackedCategory & { ownerId: string })[] = [];
  async list(ownerId: string) {
    return this.items.filter((item) => item.ownerId === ownerId).map(({ category, offerShownAt, offerDismissedAt, suggested }) => ({ category, offerShownAt, offerDismissedAt, ...(suggested ? { suggested } : {}) }));
  }
  async dismiss(ownerId: string, category: string, at: Date) {
    const item = this.items.find((entry) => entry.ownerId === ownerId && entry.category === category);
    if (!item) return false;
    item.offerDismissedAt = at.toISOString();
    return true;
  }
  async claimChatOffers(ownerId: string, categories: string[], at: Date) {
    const claimed = this.items.filter((item) => item.ownerId === ownerId && categories.includes(item.category) && canOfferAgain(item, at));
    for (const item of claimed) item.offerShownAt = at.toISOString();
    return claimed.map((item) => item.category);
  }
  async suggest(ownerId: string, categories: string[]) {
    for (const category of categories) {
      if (!this.items.some((item) => item.ownerId === ownerId && item.category === category)) this.items.push({ ownerId, category, offerShownAt: null, offerDismissedAt: null, suggested: true });
    }
  }
  async forget(ownerId: string, category: string) {
    this.items = this.items.filter((item) => !(item.ownerId === ownerId && item.category === category));
  }
}

/** True when a chat offer may be made: never made, or declined at least 30 days ago and not made since. */
export function canOfferAgain(item: Pick<TrackedCategory, "offerShownAt" | "offerDismissedAt">, at: Date): boolean {
  if (!item.offerShownAt) return !item.offerDismissedAt || at.getTime() - Date.parse(item.offerDismissedAt) >= QUIET_MS;
  return Boolean(item.offerDismissedAt) && item.offerDismissedAt! >= item.offerShownAt && at.getTime() - Date.parse(item.offerDismissedAt!) >= QUIET_MS;
}
const QUIET_MS = OFFER_QUIET_DAYS * 86_400_000;

type Row = { category: string; offer_shown_at: Date | null; offer_dismissed_at: Date | null; suggested: boolean };
const missingColumn = (error: unknown) => (error instanceof DatabaseError ? error.sqlState : (error as { code?: unknown } | null)?.code) === "42703";
const missingTable = (error: unknown) => (error instanceof DatabaseError ? error.sqlState : (error as { code?: unknown } | null)?.code) === "42P01";

export function createSupabaseTrackedStore(settings: SupabaseSettings): TrackedStore {
  return {
    async list(ownerId) {
      // On the Home and Budgets critical path: before the migration runs there's simply nothing tracked.
      try {
        // Read through the row as JSON, so this works before the suggested_at column's migration has run.
        const rows = await query<Row>(settings, "select t.category, t.offer_shown_at, t.offer_dismissed_at, (to_jsonb(t)->>'suggested_at') is not null as suggested from public.tracked_categories t where t.owner_id=$1::uuid order by t.category", [ownerId]);
        return rows.map((row) => ({ category: row.category, offerShownAt: row.offer_shown_at?.toISOString() ?? null, offerDismissedAt: row.offer_dismissed_at?.toISOString() ?? null, ...(row.suggested ? { suggested: true } : {}) }));
      } catch (error) {
        if (missingTable(error)) return [];
        throw error;
      }
    },
    async dismiss(ownerId, category, at) {
      const rows = await query<{ category: string }>(settings, "update public.tracked_categories set offer_dismissed_at=$3::timestamptz where owner_id=$1::uuid and category=$2 returning category", [ownerId, category, at.toISOString()]);
      return rows.length > 0;
    },
    async claimChatOffers(ownerId, categories, at) {
      if (!categories.length) return [];
      // One statement, so two open tabs never both post the same offer.
      const quiet = new Date(at.getTime() - QUIET_MS).toISOString();
      const rows = await query<{ category: string }>(settings, `update public.tracked_categories set offer_shown_at=$3::timestamptz
        where owner_id=$1::uuid and category = any($2::text[])
          and ((offer_shown_at is null and (offer_dismissed_at is null or offer_dismissed_at <= $4::timestamptz))
            or (offer_shown_at is not null and offer_dismissed_at >= offer_shown_at and offer_dismissed_at <= $4::timestamptz))
        returning category`, [ownerId, categories, at.toISOString(), quiet]);
      return rows.map((row) => row.category).sort();
    },
    async suggest(ownerId, categories, at) {
      if (!categories.length) return;
      try {
        await query(settings, "insert into public.tracked_categories (owner_id, category, created_at, suggested_at) select $1::uuid, category, $3::timestamptz, $3::timestamptz from unnest($2::text[]) as category on conflict (owner_id, category) do nothing", [ownerId, categories, at.toISOString()]);
      } catch (error) {
        // Before the migrations run there is nowhere to keep a suggestion, so none is made.
        if (!missingTable(error) && !missingColumn(error)) throw error;
      }
    },
    async forget(ownerId, category) {
      try { await query(settings, "delete from public.tracked_categories where owner_id=$1::uuid and category=$2", [ownerId, category]); }
      catch (error) { if (!missingTable(error)) throw error; }
    },
  };
}
