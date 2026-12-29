import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { loadAutomatedLogging, unlinkAutomatedLogging } from "@/lib/bank/automated-logging-store";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { logError } from "@/lib/log";
import { offerSetupAgain } from "@/lib/onboarding/chat-setup";
import { fail, requireOwner } from "@/lib/web/api";

export async function POST(): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const database = owner.settings.supabase;
    if (!(await unlinkAutomatedLogging(database, owner.profile.profileId))) return fail("Automated logging isn't set up.", 404);
    await offerSetupAgain(createSupabaseMessageLog(database), owner.profile.profileId, "unlinked", new Date()).catch((error) => logError("setup_offer_after_unlink", error));
    return Response.json({ ok: true, logging: await loadAutomatedLogging(database, owner.profile.profileId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("ingest_token_unlink", error);
    return fail("Alfred couldn't unlink this iPhone. Try again.", 500);
  }
}
