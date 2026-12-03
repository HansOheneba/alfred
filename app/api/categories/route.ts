import { z } from "zod";

import { readCategories } from "@/lib/finance/categories";
import { addCategoryFor, removeCategoryFor } from "@/lib/finance/category-remove";
import { newTransactionId } from "@/lib/finance/ids";
import { createSupabaseTrackedStore } from "@/lib/finance/tracked-store";
import { logError } from "@/lib/log";
import { fail, readBody, requireOwner } from "@/lib/web/api";

/** The signed-in owner's reusable categories. */
export async function GET(): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  try {
    const ownerId = owner.profile.profileId;
    const categories = (await readCategories(owner.store, ownerId)).filter(item => item.userId === ownerId);
    return Response.json({ ok: true, ownerId, categories }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    logError("category_list", error);
    return fail("Your categories could not be loaded.", 500);
  }
}

const addBody = z.object({ name: z.string().min(1).max(80), type: z.enum(["expense", "income"]) }).strict();

/** Adds one of the owner's own categories from Settings. */
export async function POST(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, addBody);
  if (body instanceof Response) return body;
  try {
    const added = await addCategoryFor(owner.store, owner.profile, body, new Date(), newTransactionId);
    if (!added.ok) return fail(added.message, added.status);
    return Response.json({ ok: true, category: added.category });
  } catch (error) {
    logError("category_add", error);
    return fail("That category could not be added.", 500);
  }
}

const removeBody = z.object({ categoryId: z.string().min(1).max(80), moveTo: z.string().min(1).max(40).nullish() }).strict();

/** Removes one of the owner's own categories; its payments move to `moveTo`, or to Misc (Other for money in). */
export async function DELETE(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const body = await readBody(request, removeBody);
  if (body instanceof Response) return body;
  try {
    const removed = await removeCategoryFor(owner.store, owner.profile, body, new Date());
    if (!removed.ok) return fail(removed.message, removed.status);
    // Tracking is a nicety: a leftover row must never undo a category that is already gone.
    await createSupabaseTrackedStore(owner.settings.supabase).forget(owner.profile.profileId, removed.name).catch((error) => logError("category_untrack", error));
    return Response.json({ ok: true, name: removed.name, movedTo: removed.movedTo, moved: removed.moved });
  } catch (error) {
    logError("category_remove", error);
    return fail("That category could not be removed.", 500);
  }
}
