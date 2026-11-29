/** The icons and colours someone can give a category they make, in the order the picker shows them. */
export const CATEGORY_ICONS = [
  "scissors", "shopping-cart", "car", "fork-knife", "lightning", "wifi-high", "device-mobile", "receipt",
  "money", "coins", "piggy-bank", "target", "briefcase", "tag", "globe", "user",
] as const;
export const CATEGORY_TONES = ["rent", "transport", "groceries", "eating", "utilities", "data", "income", "other"] as const;

export type CategoryIcon = typeof CATEGORY_ICONS[number];
export type CategoryStyleTone = typeof CATEGORY_TONES[number];

export const isCategoryIcon = (value: unknown): value is CategoryIcon => typeof value === "string" && (CATEGORY_ICONS as readonly string[]).includes(value);
export const isCategoryTone = (value: unknown): value is CategoryStyleTone => typeof value === "string" && (CATEGORY_TONES as readonly string[]).includes(value);
