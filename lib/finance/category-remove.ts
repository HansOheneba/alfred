import type { UserProfile } from "@/lib/config";
import { categoryList, readCategories } from "@/lib/finance/categories";
import type { FinanceStore } from "@/lib/finance/store";
import type { CategoryRecord } from "@/lib/finance/types";

/** Where a removed category's payments go when nothing else is picked. */
export const fallbackCategory = (type: CategoryRecord["type"]) => (type === "expense" ? "Misc" : "Other");

/** The categories a removed one can be merged into: every other one of the same kind, the fallback first. */
export function mergeTargets(category: CategoryRecord, custom: readonly CategoryRecord[]): string[] {
  const fallback = fallbackCategory(category.type);
  const rest = categoryList(category.type, custom).filter((name) => name !== category.name && name !== fallback);
  return [fallback, ...rest];
}

export type CategoryRemoved =
  | { ok: true; name: string; movedTo: string; moved: number }
  | { ok: false; status: 400 | 404 | 500; message: string };

/**
 * Removes one of the person's own categories, such as one made by mistake. Its payments are never
 * lost: they move to the category picked, or to Misc (Other for money in). Picking a category is
 * how two are merged. Built-in categories can't be removed.
 */
export async function removeCategoryFor(
  store: FinanceStore,
  profile: Pick<UserProfile, "profileId">,
  input: { categoryId: string; moveTo?: string | null },
  now: Date,
): Promise<CategoryRemoved> {
  if (!store.removeCategory) return { ok: false, status: 500, message: "Categories can't be removed right now." };
  const custom = await readCategories(store, profile.profileId);
  const category = custom.find((item) => item.categoryId === input.categoryId);
  if (!category) return { ok: false, status: 404, message: "That category isn't one of yours any more." };
  const targets = mergeTargets(category, custom);
  const asked = input.moveTo?.trim();
  const movedTo = asked ? targets.find((name) => name.toLowerCase() === asked.toLowerCase()) : targets[0];
  if (!movedTo) return { ok: false, status: 400, message: `Pick another ${category.type === "expense" ? "spending" : "money in"} category to move its payments to.` };
  const removed = await store.removeCategory(profile.profileId, category.categoryId, movedTo, now.toISOString());
  if (!removed) return { ok: false, status: 404, message: "That category isn't one of yours any more." };
  return { ok: true, name: category.name, movedTo, moved: removed.moved };
}
