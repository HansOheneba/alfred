import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { notificationJSON, privateJSON, sameOrigin } from "@/lib/notifications/http";
import { pendingCheckin, nothingToLog } from "@/lib/reminders/checkin-delivery";
import { getAuthUser } from "@/lib/supabase/session";
import { notInvitedResponse } from "@/lib/web/invited";

/** The check-in they haven't answered yet today, if any. The app shows it when it opens. */
export async function GET(): Promise<Response> {
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false }, 401);
  try {
    return privateJSON({ ok: true, pending: await pendingCheckin(getStudioSettings().supabase, user.id, new Date()) });
  } catch (error) {
    logError("checkin_pending", error);
    return privateJSON({ ok: false }, 500);
  }
}

/** "Nothing to log", from the app or straight from the notification. Answers the latest check-in only. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false }, 403);
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false, text: "Sign in to answer Alfred." }, 401);
  const refused = await notInvitedResponse(user);
  if (refused) return refused;
  let body: unknown;
  try { body = await notificationJSON(request); } catch { return privateJSON({ ok: false }, 400); }
  if (!body || typeof body !== "object" || (body as { answer?: unknown }).answer !== "nothing") return privateJSON({ ok: false }, 400);
  try {
    await nothingToLog(getStudioSettings().supabase, user.id, new Date());
    return privateJSON({ ok: true });
  } catch (error) {
    logError("checkin_quiet", error);
    return privateJSON({ ok: false, text: "Alfred couldn't save that. Try again." }, 500);
  }
}
