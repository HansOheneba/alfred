import { gotIt, isMessageId } from "@/lib/accounts/team-announcement-reply";
import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { notificationJSON, privateJSON, sameOrigin } from "@/lib/notifications/http";
import { getAuthUser } from "@/lib/supabase/session";
import { notInvitedResponse } from "@/lib/web/invited";

/** Got it under a team announcement in Chat. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false }, 403);
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false }, 401);
  const refused = await notInvitedResponse(user);
  if (refused) return refused;
  let body: unknown;
  try { body = await notificationJSON(request); } catch { return privateJSON({ ok: false }, 400); }
  const messageId = (body as { messageId?: unknown } | null)?.messageId;
  if (!isMessageId(messageId)) return privateJSON({ ok: false }, 400);
  try {
    await gotIt(getStudioSettings().supabase, user.id, messageId);
    return privateJSON({ ok: true });
  } catch (error) {
    logError("team_announcement_got_it", error);
    return privateJSON({ ok: false }, 500);
  }
}
