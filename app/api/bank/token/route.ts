import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { linkPayload, shortcutLinkUrl, stagingPass } from "@/lib/bank/shortcut-link";
import { shortcutAccount } from "@/lib/bank/shortcut-account";
import { forgetEarlierKeys, replaceIngestKey } from "@/lib/bank/ingest-keys";
import { newIngestToken } from "@/lib/bank/store";
import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";
import { bearerToken } from "@/lib/supabase/session";
import { offerSetupAgain } from "@/lib/onboarding/chat-setup";
import { fail, requireOwner } from "@/lib/web/api";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { automationHealth, type HealthSignals } from "@/lib/bank/automation-health";

export async function GET(): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const rows = await query<{ linked: boolean; rejected_at: Date | string | null; rejected_reason: string | null; last_used_at: Date | string | null; last_empty_at: Date | string | null; last_text_at: Date | string | null }>(
      owner.settings.supabase,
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

async function appWouldReplaceWorkingKey(request: Request | undefined, settings: SupabaseSettings, ownerId: string): Promise<boolean> {
  if (!request || bearerToken(request.headers.get("authorization")) === null) return false;
  const body = (await request.json().catch(() => null)) as { replace?: unknown } | null;
  if (body?.replace === true) return false;
  const rows = await query(settings, "select 1 from public.ingest_tokens where owner_id = $1::uuid and last_used_at is not null", [ownerId]);
  return rows.length > 0;
}

export async function POST(request?: Request): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    if (await appWouldReplaceWorkingKey(request, owner.settings.supabase, owner.profile.profileId)) {
      return Response.json({ ok: false, linked: true, text: "Automated logging is already on." }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }
    const { token, hash } = newIngestToken();
    const account = shortcutAccount(owner.profile.profileId);
    await replaceIngestKey(owner.settings.supabase, owner.profile.profileId, hash, account);
    const paste = linkPayload({ key: token, pass: stagingPass(process.env, owner.settings.supabase.projectRef), account });
    return Response.json({ ok: true, token, account, paste, link: shortcutLinkUrl() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("ingest_token", error);
    return fail("A forwarding key could not be created.", 500);
  }
}

export async function DELETE(request?: Request): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const removed = await query(owner.settings.supabase, "delete from public.ingest_tokens where owner_id = $1::uuid returning owner_id", [owner.profile.profileId]);
    await forgetEarlierKeys(owner.settings.supabase, owner.profile.profileId);
    if (removed.length) await offerSetupAgain(createSupabaseMessageLog(owner.settings.supabase), owner.profile.profileId, "off", new Date(), request?.headers.get("user-agent")).catch((error) => logError("setup_offer_after_turn_off", error));
    return Response.json({ ok: true });
  } catch (error) {
    logError("ingest_token_delete", error);
    return fail("Forwarding could not be turned off.", 500);
  }
}
