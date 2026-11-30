import { deleteOwnerData } from "@/lib/accounts/delete-data";
import { logError } from "@/lib/log";
import { sameOrigin } from "@/lib/notifications/http";
import { fail, requireOwner } from "@/lib/web/api";

/** "Delete my data" in Settings. The page asks first; this only runs on that yes. */
export async function DELETE(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return fail("Delete your data from the Alfred page.", 403);
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    await deleteOwnerData(owner.settings.supabase, owner.profile.profileId);
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    logError("delete-data", error);
    return fail("Your data could not be deleted. Nothing was changed, so try again.", 500);
  }
}
