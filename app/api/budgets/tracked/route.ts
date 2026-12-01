import { z } from "zod";

import { createSupabaseTrackedStore } from "@/lib/finance/tracked-store";
import { logError } from "@/lib/log";
import { fail, readBody, requireOwner } from "@/lib/web/api";

const dismissBody = z.object({ category: z.string().trim().min(1).max(40) });

/** "Not now" on a limit offer: it stays away from this category for 30 days. */
export async function PATCH(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, dismissBody);
  if (body instanceof Response) return body;
  try {
    const done = await createSupabaseTrackedStore(owner.settings.supabase).dismiss(owner.profile.profileId, body.category, new Date());
    if (!done) return fail("That category isn't being tracked.", 404);
    return Response.json({ ok: true });
  } catch (error) {
    logError("tracked_dismiss", error);
    return fail("That couldn't be saved.", 500);
  }
}
