import type { IconName } from "@/app/onboarding/icons";
import { isCategoryIcon, isCategoryTone } from "@/lib/finance/category-style";

/** A category someone made, with the icon and colour they may have picked. */
export type StyledCategory = { name: string; type: "income" | "expense"; icon?: string | null; tone?: string | null };

export type CategoryTone = "groceries" | "transport" | "eating" | "rent" | "utilities" | "data" | "income" | "invest" | "other";
export type CategoryLook = { tone: CategoryTone; icon: IconName };

const RULES: [RegExp, CategoryLook][] = [
  [/eat|restaurant|lunch|dinner|chop/, { tone: "eating", icon: "fork-knife" }],
  [/food|grocer|market|shop/, { tone: "groceries", icon: "shopping-cart" }],
  [/transport|uber|bolt|taxi|trotro|fuel|car|travel/, { tone: "transport", icon: "car" }],
  [/rent|home|house/, { tone: "rent", icon: "house" }],
  [/utilit|electric|power|water|gas|bill/, { tone: "utilities", icon: "lightning" }],
  [/data|airtime|internet|phone|subscri/, { tone: "data", icon: "wifi-high" }],
  [/invest|saving|pension/, { tone: "invest", icon: "chart-line-up" }],
  [/loan|fee|bank/, { tone: "other", icon: "bank" }],
  [/hair|barber|salon|beauty/, { tone: "rent", icon: "scissors" }],
  [/people|gift|social|family/, { tone: "eating", icon: "hand-coins" }],
];

/**
 * The colour and icon a category gets everywhere it appears. Categories are
 * free text that Alfred makes, so this matches on words and falls back to grey.
 */
export function categoryLook(category: string, type: "income" | "expense" = "expense", custom: readonly StyledCategory[] = []): CategoryLook {
  const own = custom.find((item) => item.type === type && item.name.toLowerCase() === category.toLowerCase());
  if (own && (isCategoryIcon(own.icon) || isCategoryTone(own.tone))) {
    const fallback = categoryLook(category, type);
    return { tone: isCategoryTone(own.tone) ? own.tone : fallback.tone, icon: isCategoryIcon(own.icon) ? own.icon : fallback.icon };
  }
  if (type === "income") return { tone: "income", icon: "money" };
  const name = category.toLowerCase();
  return RULES.find(([rule]) => rule.test(name))?.[1] ?? { tone: "other", icon: "wallet" };
}

/** CSS variables for a category's strong colour and soft fill. */
export const toneStyle = (tone: CategoryTone) => ({ "--fg": `var(--cat-${tone})`, "--bgc": `var(--cat-${tone}-bg)` }) as Record<string, string>;
