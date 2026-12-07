import { openAccount } from "@/lib/accounts/settings-store";
import { NOT_INVITED } from "@/lib/auth/invites";
import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { notificationJSON, privateJSON, sameOrigin } from "@/lib/notifications/http";
import { onboardingAnswersSchema } from "@/lib/onboarding/answers";
import { loadOnboardingStatus, saveOnboarding } from "@/lib/onboarding/store";
import { getAuthUser } from "@/lib/supabase/session";
import { coveredByOnboarding } from "@/lib/announcements/store";
import { bankTextsOn } from "@/lib/bank/switch";

/** Whether onboarding is done; the tab bar reads this. */
export async function GET(): Promise<Response> {
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false }, 401);
  try {
    const status = await loadOnboardingStatus(getStudioSettings().supabase, user.id);
    return privateJSON({ ok: true, onboarded: status.onboarded });
  } catch (error) {
    logError("onboarding_status", error);
    return privateJSON({ ok: false }, 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false, text: "Finish setting up from the Alfred page." }, 403);
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false, text: "Sign in to finish setting up." }, 401);
  let json: unknown;
  try {
    json = await notificationJSON(request);
  } catch {
    return privateJSON({ ok: false, text: "Those answers could not be read." }, 400);
  }
  const parsed = onboardingAnswersSchema.safeParse(json);
  if (!parsed.success) return privateJSON({ ok: false, text: "Some answers are missing. Go back and check them." }, 400);
  try {
    const settings = getStudioSettings().supabase;
    if ((await openAccount(settings, user)) === "not_invited") return privateJSON({ ok: false, text: NOT_INVITED }, 403);
    const now = new Date();
    const saved = await saveOnboarding({ settings, ownerId: user.id, answers: parsed.data, now });
    // What onboarding shows next is never announced to them again as something new.
    await coveredByOnboarding(settings, user.id, { userAgent: request.headers.get("user-agent"), bankTextsOn: bankTextsOn() }, now);
    return privateJSON({ ok: true, tracked: saved.tracked });
  } catch (error) {
    logError("onboarding_save", error);
    return privateJSON({ ok: false, text: "Alfred couldn't save that. Try again." }, 500);
  }
}
