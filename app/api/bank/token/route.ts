import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { linkPayload, shortcutLinkUrl, stagingPass } from "@/lib/bank/shortcut-link";
import { shortcutAccount } from "@/lib/bank/shortcut-account";
import { forgetEarlierKeys, replaceIngestKey } from "@/lib/bank/ingest-keys";
import { newIngestToken } from "@/lib/bank/store";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import { offerSetupAgain } from "@/lib/onboarding/chat-setup";
import { fail, requireOwner } from "@/lib/web/api";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { automationHealth, type HealthSignals } from "@/lib/bank/automation-health";

/** Whether the person's current key has reached Alfred from their phone, as "Link to my account" does, and how the automation is doing. */
export async function GET(): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const rows = await query<{ linked: boolean; rejected_at: Date | string | null; rejected_reason: string | null; last_used_at: Date | string | null; last_empty_at: Date | string | null; last_text_at: Date | string | null }>(
      owner.settings.supabase,
      // A turned-away attempt only counts while it's newer than the last time the phone got through.
      `select last_used_at is not null as linked,
         case when last_rejected_at > coalesce(last_used_at, '-infinity') then last_rejected_at end as rejected_at,
         case when last_rejected_at > coalesce(last_used_at, '-infinity') then last_rejected_reason end as rejected_reason,
         last_used_at, last_empty_at, last_text_at
       from public.ingest_tokens where owner_id = $1::uuid`,
      [owner.profile.profileId],
    );
    const row = rows[0];
    const iso = (at: Date | string | null | undefined) => (at ? new Date(at).toISOString() : null);
    const rejected = row?.rejected_at ? { at: iso(row.rejected_at), reason: row.rejected_reason ?? "old_key" } : null;
    const signals: HealthSignals = { hasKey: Boolean(row), lastUsedAt: iso(row?.last_used_at), lastEmptyAt: iso(row?.last_empty_at), lastRejectedAt: rejected?.at ?? null, lastTextAt: iso(row?.last_text_at) };
    return Response.json({ ok: true, linked: row?.linked === true, rejected, signals, health: automationHealth(signals) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("ingest_token_linked", error);
    return fail("Alfred couldn't check your shortcut.", 500);
  }
}

/**
 * Creates (or replaces) the person's forwarding key. The key is shown once and only its hash is kept.
 * `paste` is what the person pastes once when Shortcuts adds Send to Alfred; `link` runs it to confirm the link.
 */
export async function POST(): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const { token, hash } = newIngestToken();
    const account = shortcutAccount(owner.profile.profileId);
    // The key it replaces keeps working, so a shortcut already on the phone isn't cut off.
    await replaceIngestKey(owner.settings.supabase, owner.profile.profileId, hash, account);
    // What the shortcut asks for on import; the person pastes it there.
    const paste = linkPayload({ key: token, pass: stagingPass(process.env, owner.settings.supabase.projectRef), account });
    return Response.json({ ok: true, token, paste, link: shortcutLinkUrl() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("ingest_token", error);
    return fail("A forwarding key could not be created.", 500);
  }
}

/** Turns off message forwarding until a new key is created. */
export async function DELETE(): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const removed = await query(owner.settings.supabase, "delete from public.ingest_tokens where owner_id = $1::uuid returning owner_id", [owner.profile.profileId]);
    await forgetEarlierKeys(owner.settings.supabase, owner.profile.profileId);
    // Alfred offers the setup again in Chat; turning off stands even if that card can't be saved.
    if (removed.length) await offerSetupAgain(createSupabaseMessageLog(owner.settings.supabase), owner.profile.profileId, "off", new Date()).catch((error) => logError("setup_offer_after_turn_off", error));
    return Response.json({ ok: true });
  } catch (error) {
    logError("ingest_token_delete", error);
    return fail("Forwarding could not be turned off.", 500);
  }
}
