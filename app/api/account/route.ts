import { closeAccount } from "@/lib/accounts/close-account";
import { feedbackBucket } from "@/lib/feedback/storage";
import { logError } from "@/lib/log";
import { sameOrigin } from "@/lib/notifications/http";
import { createSupabaseServerClient } from "@/lib/supabase/session";
import { fail, requireOwner } from "@/lib/web/api";

/** "Close my account" in Your profile. The page asks first; this only runs on that yes. */
export async function DELETE(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return fail("Close your account from the Alfred page.", 403);
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const bucket = feedbackBucket();
  try {
    await closeAccount(
      owner.settings.supabase,
      owner.profile.profileId,
      bucket
        ? async (paths) => {
            const { error } = await bucket.remove(paths);
            if (error) throw error;
          }
        : null,
    );
  } catch (error) {
    logError("close-account", error);
    return fail("Your account couldn’t be closed. Nothing was changed, so try again.", 500);
  }
  // The sign-in is gone; clear this browser's cookies too.
  try {
    const supabase = await createSupabaseServerClient();
    if (supabase) await supabase.auth.signOut({ scope: "local" });
  } catch (error) {
    logError("close-account-sign-out", error);
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
