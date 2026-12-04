import type { AutomatedLogging } from "@/lib/bank/automated-logging";
import { newIngestToken } from "@/lib/bank/store";
import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

export async function loadAutomatedLogging(settings: SupabaseSettings, ownerId: string): Promise<AutomatedLogging> {
  const rows = await query<{ linked: boolean; last_text: Date | string | null }>(
    settings,
    `select t.last_used_at is not null as linked,
       (select max(b.created_at) from public.bank_messages b where b.owner_id = t.owner_id and b.channel = 'shortcut') as last_text
     from public.ingest_tokens t where t.owner_id = $1::uuid`,
    [ownerId],
  );
  const row = rows[0];
  if (!row) return { status: "not_set_up" };
  return { status: row.linked ? "on" : "not_linked", lastText: row.last_text === null ? null : new Date(row.last_text).toISOString() };
}

/**
 * Keeps the setup but stops the key on the phone working: the stored hash becomes one of a fresh key
 * nobody holds. Link again hands the phone a new key. False when there was nothing set up.
 */
export async function unlinkAutomatedLogging(settings: SupabaseSettings, ownerId: string): Promise<boolean> {
  const rows = await query<{ owner_id: string }>(
    settings,
    "update public.ingest_tokens set token_hash = $2, last_used_at = null where owner_id = $1::uuid returning owner_id::text",
    [ownerId, newIngestToken().hash],
  );
  return rows.length > 0;
}
