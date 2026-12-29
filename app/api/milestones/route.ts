import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { loadMilestonesHome } from "@/lib/milestones/home";
import { checkInToday } from "@/lib/milestones/store";
import { fromAlfred, notificationJSON, privateJSON } from "@/lib/notifications/http";
import { createSupabaseAccountDirectory } from "@/lib/accounts/supabase-directory";
import { getAuthUser } from "@/lib/supabase/session";
import { requireOwner } from "@/lib/web/api";
import { notInvitedResponse } from "@/lib/web/invited";

export async function GET(): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const { profileId, timezone } = owner.profile;
  try {
    return privateJSON({ ok: true, ownerId: profileId, milestones: await loadMilestonesHome(owner.settings.supabase, profileId, timezone, new Date()) });
  } catch (error) {
    logError("milestones_read", error);
    return privateJSON({ ok: false, text: "Your milestones could not be loaded." }, 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!fromAlfred(request)) return privateJSON({ ok: false }, 403);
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
