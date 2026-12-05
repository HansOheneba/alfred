import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { checkInToday } from "@/lib/milestones/store";
import { notificationJSON, privateJSON, sameOrigin } from "@/lib/notifications/http";
import { createSupabaseAccountDirectory } from "@/lib/accounts/supabase-directory";
import { getAuthUser } from "@/lib/supabase/session";
import { notInvitedResponse } from "@/lib/web/invited";

/** "Looks right" on today's automatic payments, from the Today sheet on Home: it earns today. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false }, 403);
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false }, 401);
  const refused = await notInvitedResponse(user);
  if (refused) return refused;
  let body: unknown;
  try { body = await notificationJSON(request); } catch { return privateJSON({ ok: false }, 400); }
  if ((body as { answer?: unknown } | null)?.answer !== "looks_right") return privateJSON({ ok: false }, 400);
  const settings = getStudioSettings();
  try {
    const profile = await createSupabaseAccountDirectory(settings.supabase).loadOwner(user.id);
    if (!profile) return privateJSON({ ok: false }, 409);
    await checkInToday(settings.supabase, { ownerId: user.id, timezone: profile.timezone, now: new Date(), source: "looks_right" });
    return privateJSON({ ok: true });
  } catch (error) {
    logError("milestone_looks_right", error);
    return privateJSON({ ok: false }, 500);
  }
}
