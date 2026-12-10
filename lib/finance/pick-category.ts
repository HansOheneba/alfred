import { readCategories, normalizeCategory, validateCategoryName } from "@/lib/finance/categories";
import { isCategoryIcon, isCategoryTone } from "@/lib/finance/category-style";
import type { FinanceStore } from "@/lib/finance/store";
import type { TransactionType } from "@/lib/finance/types";

export type CategoryStyle = { icon?: string | null; tone?: string | null };

export async function pickCategory(input: {
  store: FinanceStore;
  userId: string;
  raw: string;
  type: TransactionType;
  style?: CategoryStyle;
  createId: () => string;
  now: Date;
}): Promise<{ ok: true; name: string } | { ok: false; message: string }> {
  const custom = await readCategories(input.store, input.userId);
  const known = normalizeCategory(input.raw, input.type, custom);
  if (known) return { ok: true, name: known };
  if (!input.store.createCategory) return { ok: false, message: "Pick one of your categories." };
  const checked = validateCategoryName(input.raw, input.type, custom);
  if (!checked.ok) return { ok: false, message: checked.message };
  const saved = await input.store.createCategory({
    categoryId: input.createId(),
    userId: input.userId,
    name: checked.name,
    type: input.type,
    createdAt: input.now.toISOString(),
    icon: isCategoryIcon(input.style?.icon) ? input.style.icon : null,
    tone: isCategoryTone(input.style?.tone) ? input.style.tone : null,
  });
  return { ok: true, name: saved.name };
}
