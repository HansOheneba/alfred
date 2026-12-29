import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";


const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isStopToken = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export const STOP_BY_TOKEN = "update public.email_preferences set news = false, updated_at = now() where stop_token = $1::uuid returning owner_id";

export async function stopNewsEmails(settings: SupabaseSettings, token: string): Promise<boolean> {
  if (!isStopToken(token)) return false;
  return (await query(settings, STOP_BY_TOKEN, [token])).length > 0;
}

export async function loadNewsEmails(settings: SupabaseSettings, ownerId: string): Promise<boolean> {
  const rows = await query<{ news: boolean }>(settings, "select news from public.email_preferences where owner_id = $1::uuid", [ownerId]);
  return rows[0]?.news ?? true;
}

export async function saveNewsEmails(settings: SupabaseSettings, ownerId: string, on: boolean): Promise<void> {
  await query(
    settings,
    `insert into public.email_preferences (owner_id, news) values ($1::uuid, $2)
     on conflict (owner_id) do update set news = excluded.news, updated_at = now()`,
    [ownerId, on],
  );
}
