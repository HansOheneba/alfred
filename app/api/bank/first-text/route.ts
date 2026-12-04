import { firstTextSinceKey } from "@/lib/bank/first-text";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { logError } from "@/lib/log";
import { fail, requireOwner } from "@/lib/web/api";

/** The first payment text since the forwarding key was made, or null while Alfred is still waiting for one. */
export async function GET(): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const first = await firstTextSinceKey(owner.settings.supabase, owner.profile.profileId);
    return Response.json({ ok: true, first }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("bank_first_text", error);
    return fail("Alfred couldn't check for your first text.", 500);
  }
}
