import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { notificationJSON, privateJSON, sameOrigin } from "@/lib/notifications/http";
import { saveBudgetAlerts } from "@/lib/reminders/budget-alerts";
import { saveNewsEmails } from "@/lib/email/news";
import { saveMilestonesOn } from "@/lib/milestones/store";
import { bearerToken, getAuthUser } from "@/lib/supabase/session";
import { notInvitedResponse } from "@/lib/web/invited";

/** Turns budget alerts, news emails or Milestones on or off. */
export async function POST(request: Request): Promise<Response> {
  // getAuthUser judges a Bearer request by its token alone, never a cookie, and no
  // other site can attach someone's token, so only cookie requests need the origin check.
  const fromApp = bearerToken(request.headers.get("authorization")) !== null;
  if (!fromApp && !sameOrigin(request)) return privateJSON({ ok: false, text: "Change reminders from the Alfred page." }, 403);
  const user = await getAuthUser();
  if (!user) return privateJSON({ ok: false, text: "Sign in to change reminders." }, 401);
  const refused = await notInvitedResponse(user);
  if (refused) return refused;
  let json: unknown;
  try {
    json = await notificationJSON(request);
  } catch {
    return privateJSON({ ok: false, text: "That choice could not be read." }, 400);
  }
  const budgetAlerts = (json as { budgetAlerts?: unknown } | null)?.budgetAlerts;
  if (typeof budgetAlerts === "boolean") {
    try {
      await saveBudgetAlerts(getStudioSettings().supabase, user.id, budgetAlerts);
      return privateJSON({ ok: true, budgetAlerts });
    } catch (error) {
      logError("budget_alerts_save", error);
      return privateJSON({ ok: false, text: "Couldn’t save" }, 500);
    }
  }
  const newsEmails = (json as { newsEmails?: unknown } | null)?.newsEmails;
  if (typeof newsEmails === "boolean") {
    try {
      await saveNewsEmails(getStudioSettings().supabase, user.id, newsEmails);
      return privateJSON({ ok: true, newsEmails });
    } catch (error) {
      logError("news_emails_save", error);
      return privateJSON({ ok: false, text: "Couldn’t save" }, 500);
    }
  }
  const milestones = (json as { milestones?: unknown } | null)?.milestones;
  if (typeof milestones === "boolean") {
    try {
      await saveMilestonesOn(getStudioSettings().supabase, user.id, milestones);
      return privateJSON({ ok: true, milestones });
    } catch (error) {
      logError("milestones_save", error);
      return privateJSON({ ok: false, text: "Couldn’t save" }, 500);
    }
  }
  return privateJSON({ ok: false, text: "That choice could not be read." }, 400);
}
