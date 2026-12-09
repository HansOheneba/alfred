import type { AutomatedLogging } from "@/lib/bank/automated-logging";
import { automationHealth } from "@/lib/bank/automation-health";
import { forgetEarlierKeys } from "@/lib/bank/ingest-keys";
import { newIngestToken } from "@/lib/bank/store";
import { bankTextsOn } from "@/lib/bank/switch";
import { showsBalanceTexts } from "@/lib/onboarding/balance-texts";
import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

export async function loadAutomatedLogging(settings: SupabaseSettings, ownerId: string): Promise<AutomatedLogging> {
  const rows = await query<{ last_used_at: Date | string | null; last_empty_at: Date | string | null; last_rejected_at: Date | string | null; last_text: Date | string | null }>(
    settings,
    // A text turned away as not a payment still shows the automation works, so it counts as the last text too.
    `select t.last_used_at, t.last_empty_at, t.last_rejected_at,
       greatest(t.last_text_at, (select max(b.created_at) from public.bank_messages b where b.owner_id = t.owner_id and b.channel = 'shortcut')) as last_text
     from public.ingest_tokens t where t.owner_id = $1::uuid`,
    [ownerId],
  );
  const row = rows[0];
  if (!row) return { status: "not_set_up" };
  const iso = (at: Date | string | null) => (at === null ? null : new Date(at).toISOString());
  const lastText = iso(row.last_text);
  const health = automationHealth({ hasKey: true, lastUsedAt: iso(row.last_used_at), lastEmptyAt: iso(row.last_empty_at), lastRejectedAt: iso(row.last_rejected_at), lastTextAt: lastText });
  const problem = health === "old_key" || health === "no_text" ? health : null;
  return { status: row.last_used_at !== null ? "on" : "not_linked", lastText, ...(problem ? { problem } : {}) };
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
  // Earlier keys Copy my key kept working stop too.
  await forgetEarlierKeys(settings, ownerId);
  return rows.length > 0;
}

/**
 * The Home banner's Not now is kept per account in public.announcements, under an id that isn't one of the
 * Something new announcements, so it never comes back on another device and never shows as a pop-up.
 */
const HOME_BANNER = "logging-banner";

/** Home offers automated logging until the shortcut is linked, unless they said Not now to the banner. */
export async function showsLoggingBanner(settings: SupabaseSettings, ownerId: string): Promise<boolean> {
  const rows = await query<{ shows: boolean }>(
    settings,
    `select not exists (select 1 from public.ingest_tokens where owner_id = $1::uuid and last_used_at is not null)
        and not exists (select 1 from public.announcements where owner_id = $1::uuid and announcement = $2::text) as shows`,
    [ownerId, HOME_BANNER],
  );
  return rows[0]?.shows === true;
}

/** Whether Home shows the banner: only an iPhone that gets balance texts asks the database, and a failed check shows none. */
export async function homeLoggingBanner(settings: SupabaseSettings, ownerId: string, userAgent: string | null): Promise<boolean> {
  return showsBalanceTexts(userAgent, bankTextsOn()) && showsLoggingBanner(settings, ownerId).catch(() => false);
}

/** Not now on the Home banner, for good. Saying it twice changes nothing. */
export async function dismissLoggingBanner(settings: SupabaseSettings, ownerId: string): Promise<void> {
  await query(
    settings,
    `insert into public.announcements (owner_id, announcement, answer, answered_at) values ($1::uuid, $2::text, 'not_now', now())
     on conflict (owner_id, announcement) do nothing`,
    [ownerId, HOME_BANNER],
  );
}
