import { shortcutAccount, shortcutLinkUrl, stagingPass } from "@/lib/bank/shortcut-link";
import { newIngestToken } from "@/lib/bank/store";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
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
 * `link` is the "Link to my account" address that hands the key to the shortcut.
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
    const link = shortcutLinkUrl({
      key: token,
      pass: stagingPass(process.env, owner.settings.supabase.projectRef),
      account: shortcutAccount(owner.profile.profileId),
    });
    return Response.json({ ok: true, token, link }, { headers: { "Cache-Control": "no-store" } });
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
    await query(owner.settings.supabase, "delete from public.ingest_tokens where owner_id = $1::uuid", [owner.profile.profileId]);
    return Response.json({ ok: true });
  } catch (error) {
    logError("ingest_token_delete", error);
    return fail("Forwarding could not be turned off.", 500);
  }
}
