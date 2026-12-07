import { dismissLoggingBanner } from "@/lib/bank/automated-logging-store";
import { logError } from "@/lib/log";
import { privateJSON, sameOrigin } from "@/lib/notifications/http";
import { requireOwner } from "@/lib/web/api";

/** Not now on the Home banner: it stays hidden for this account, on every device. */
export async function DELETE(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false }, 403);
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    await dismissLoggingBanner(owner.settings.supabase, owner.profile.profileId);
    return privateJSON({ ok: true });
  } catch (error) {
    logError("logging_banner_dismiss", error);
    return privateJSON({ ok: false, text: "That couldn’t be saved. Try again." }, 500);
  }
}
