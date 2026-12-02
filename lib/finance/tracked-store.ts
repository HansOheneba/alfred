import type { SupabaseSettings } from "@/lib/config";
import { DatabaseError } from "@/lib/errors";
import type { TrackedCategory } from "@/lib/finance/budget-offer";
import { query } from "@/lib/supabase/connection";

/** The categories someone keeps track of with no limit, and where the limit offer stands for each. */
export type TrackedStore = {
  list(ownerId: string): Promise<TrackedCategory[]>;
  /** "Not now": the offer stays away for 30 days. */
  dismiss(ownerId: string, category: string, at: Date): Promise<boolean>;
  /** Claims the one chat offer for each category; returns the ones claimed now. */
  claimChatOffers(ownerId: string, categories: string[], at: Date): Promise<string[]>;
  /** Stops keeping track of a category that was removed. */
  forget(ownerId: string, category: string): Promise<void>;
};

export class MemoryTrackedStore implements TrackedStore {
  items: (TrackedCategory & { ownerId: string })[] = [];
  async list(ownerId: string) {
    return this.items.filter((item) => item.ownerId === ownerId).map(({ category, offerShownAt, offerDismissedAt }) => ({ category, offerShownAt, offerDismissedAt }));
  }
  async dismiss(ownerId: string, category: string, at: Date) {
    const item = this.items.find((entry) => entry.ownerId === ownerId && entry.category === category);
    if (!item) return false;
    item.offerDismissedAt = at.toISOString();
    return true;
  }
  async claimChatOffers(ownerId: string, categories: string[], at: Date) {
    const claimed = this.items.filter((item) => item.ownerId === ownerId && categories.includes(item.category) && item.offerShownAt === null);
    for (const item of claimed) item.offerShownAt = at.toISOString();
    return claimed.map((item) => item.category);
  }
  async forget(ownerId: string, category: string) {
    this.items = this.items.filter((item) => !(item.ownerId === ownerId && item.category === category));
  }
}

type Row = { category: string; offer_shown_at: Date | null; offer_dismissed_at: Date | null };
const missingTable = (error: unknown) => (error instanceof DatabaseError ? error.sqlState : (error as { code?: unknown } | null)?.code) === "42P01";

export function createSupabaseTrackedStore(settings: SupabaseSettings): TrackedStore {
  return {
    async list(ownerId) {
      // On the Home and Budgets critical path: before the migration runs there's simply nothing tracked.
      try {
        const rows = await query<Row>(settings, "select category, offer_shown_at, offer_dismissed_at from public.tracked_categories where owner_id=$1::uuid order by category", [ownerId]);
        return rows.map((row) => ({ category: row.category, offerShownAt: row.offer_shown_at?.toISOString() ?? null, offerDismissedAt: row.offer_dismissed_at?.toISOString() ?? null }));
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
      const rows = await query<{ category: string }>(settings, "update public.tracked_categories set offer_shown_at=$3::timestamptz where owner_id=$1::uuid and category = any($2::text[]) and offer_shown_at is null returning category", [ownerId, categories, at.toISOString()]);
      return rows.map((row) => row.category).sort();
    },
    async forget(ownerId, category) {
      try { await query(settings, "delete from public.tracked_categories where owner_id=$1::uuid and category=$2", [ownerId, category]); }
      catch (error) { if (!missingTable(error)) throw error; }
    },
  };
}
