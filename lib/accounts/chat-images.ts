import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

/** The copy of a Chat picture kept for their bubble: already shrunk by the browser. */
export const SHOWN_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_SHOWN_IMAGE_BYTES = 400 * 1024;
export type ShownImage = { mime: (typeof SHOWN_IMAGE_TYPES)[number]; bytes: Buffer };

export function isShownImageType(mime: string): mime is ShownImage["mime"] {
  return (SHOWN_IMAGE_TYPES as readonly string[]).includes(mime);
}

/** Keeps the picture for one message. Sending the same message again keeps the first copy. */
export async function saveChatImage(settings: SupabaseSettings, ownerId: string, clientId: string, image: ShownImage): Promise<void> {
  await query(
    settings,
    `insert into public.chat_images (owner_id, client_id, mime, bytes) values ($1::uuid, $2::text, $3::text, $4::bytea)
     on conflict (owner_id, client_id) do nothing`,
    [ownerId, clientId, image.mime, image.bytes],
  );
}

/** Their own picture only: another owner's client id finds nothing. */
export async function readChatImage(settings: SupabaseSettings, ownerId: string, clientId: string): Promise<ShownImage | null> {
  const rows = await query<{ mime: ShownImage["mime"]; bytes: Buffer }>(
    settings,
    `select mime, bytes from public.chat_images where owner_id = $1::uuid and client_id = $2::text`,
    [ownerId, clientId],
  );
  return rows[0] ?? null;
}
