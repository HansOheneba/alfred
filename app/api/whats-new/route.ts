import { loadWhatsNew } from "@/lib/accounts/whats-new";
import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { privateJSON } from "@/lib/notifications/http";
import { getAuthUser } from "@/lib/supabase/session";
import { notInvitedResponse } from "@/lib/web/invited";

/** The What's new page's posts, newest first. */
export async function GET(): Promise<Response> {
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false, text: "Sign in to see what’s new." }, 401);
  const refused = await notInvitedResponse(user);
  if (refused) return refused;
  try {
    return privateJSON({ ok: true, posts: await loadWhatsNew(getStudioSettings().supabase) });
  } catch (error) {
    logError("whats_new_load", error);
    return privateJSON({ ok: false, text: "Couldn’t load what’s new." }, 500);
  }
}
