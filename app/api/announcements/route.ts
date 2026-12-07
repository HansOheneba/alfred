import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { announceOnHome } from "@/lib/announcements/store";
import { bankTextsOn } from "@/lib/bank/switch";
import { logError } from "@/lib/log";
import { privateJSON, sameOrigin } from "@/lib/notifications/http";
import { requireOwner } from "@/lib/web/api";

/**
 * Home has opened. Returns the announcement to show as a pop-up, once, and puts
 * Alfred's message about it in Chat at the same moment. Null when there's nothing new.
 */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false }, 403);
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const settings = owner.settings.supabase;
    const show = await announceOnHome({
      settings,
      log: createSupabaseMessageLog(settings),
      ownerId: owner.profile.profileId,
      audience: { userAgent: request.headers.get("user-agent"), bankTextsOn: bankTextsOn(), onboarded: owner.profile.setup?.onboarded !== false },
      now: new Date(),
    });
    return privateJSON({ ok: true, show });
  } catch (error) {
    logError("announcement_home", error);
    return privateJSON({ ok: false }, 500);
  }
}
