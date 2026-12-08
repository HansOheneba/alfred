import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { linkPayload, shortcutAccount, shortcutLinkUrl, stagingPass } from "@/lib/bank/shortcut-link";
import { newIngestToken } from "@/lib/bank/store";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import { offerSetupAgain } from "@/lib/onboarding/chat-setup";
import { fail, requireOwner } from "@/lib/web/api";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";

/** Whether the person's current key has reached Alfred from their phone, as "Link to my account" does. */
export async function GET(): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const rows = await query<{ linked: boolean }>(
      owner.settings.supabase,
      "select last_used_at is not null as linked from public.ingest_tokens where owner_id = $1::uuid",
      [owner.profile.profileId],
    );
    return Response.json({ ok: true, linked: rows[0]?.linked === true }, { headers: { "Cache-Control": "no-store" } });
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
    await query(
      owner.settings.supabase,
      `insert into public.ingest_tokens (owner_id, token_hash) values ($1::uuid, $2)
       on conflict (owner_id) do update set token_hash = excluded.token_hash, created_at = now(), last_used_at = null`,
      [owner.profile.profileId, hash],
    );
    // What the shortcut asks for on import; the person pastes it there.
    const paste = linkPayload({
      key: token,
      pass: stagingPass(process.env, owner.settings.supabase.projectRef),
      account: shortcutAccount(owner.profile.profileId),
    });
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
    // Alfred offers the setup again in Chat; turning off stands even if that card can't be saved.
    if (removed.length) await offerSetupAgain(createSupabaseMessageLog(owner.settings.supabase), owner.profile.profileId, "off", new Date()).catch((error) => logError("setup_offer_after_turn_off", error));
    return Response.json({ ok: true });
  } catch (error) {
    logError("ingest_token_delete", error);
    return fail("Forwarding could not be turned off.", 500);
  }
}
