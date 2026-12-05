import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";
import { readUpdates, type Update } from "@/lib/whats-new";

/** Every What's new the team has posted, newest first, for the What's new page in Settings. */
export type WhatsNewPost = { id: string; updates: Update[]; postedAt: string };

export const WHATS_NEW = `select id::text, updates, created_at from public.team_announcements
  where kind = 'whats_new' order by created_at desc limit 50`;

export async function loadWhatsNew(settings: SupabaseSettings): Promise<WhatsNewPost[]> {
  const rows = await query<{ id: string; updates: unknown; created_at: Date }>(settings, WHATS_NEW);
  return rows.map((row) => ({ id: row.id, updates: readUpdates(row.updates), postedAt: row.created_at.toISOString() })).filter((post) => post.updates.length);
}
