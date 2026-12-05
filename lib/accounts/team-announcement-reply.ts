import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

/** What Alfred says after Got it under a team announcement. Fixed words, no model call. */
export const GOT_IT_REPLY = "Anything to log today?";

/**
 * Got it under one of their announcement cards: the card keeps the tap, so the button goes, and
 * Alfred asks if there's anything to log. Only their own card, and a second tap adds nothing.
 */
export const GOT_IT = `with card as (
    update public.messages set meta = jsonb_set(meta, '{teamAnnouncement,gotIt}', 'true'::jsonb)
    where id = $2::uuid and owner_id = $1::uuid and intent = 'announcement:team' and meta ? 'teamAnnouncement'
    returning conversation_id, owner_id, client_id
  )
  insert into public.messages (conversation_id, owner_id, channel, role, body, client_id, intent)
  select conversation_id, owner_id, 'web', 'assistant', $3, client_id || '_got_it', 'announcement:got_it' from card
  on conflict (owner_id, client_id, role) where client_id is not null do nothing
  returning id::text`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isMessageId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export async function gotIt(settings: SupabaseSettings, ownerId: string, messageId: string): Promise<void> {
  await query(settings, GOT_IT, [ownerId, messageId, GOT_IT_REPLY]);
}
