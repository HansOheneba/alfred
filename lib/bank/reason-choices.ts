import { INCOME_CATEGORIES, type EXPENSE_CATEGORIES } from "@/lib/finance/categories";

export const OUT_CHOICES = ["Food", "Transport", "People", "Personal", "Utilities", "Social", "Subscriptions", "Misc"] as const satisfies readonly (typeof EXPENSE_CATEGORIES)[number][];
export const IN_CHOICES = INCOME_CATEGORIES;
export const IN_BUTTONS: readonly (typeof IN_CHOICES)[number][] = ["Salary", "Gift", "Refund", "Other"];
export const BETWEEN_ACCOUNTS = "Between my accounts";

export function reasonChoices(direction: "in" | "out"): readonly string[] {
  return direction === "out" ? [...OUT_CHOICES, BETWEEN_ACCOUNTS] : [...IN_BUTTONS.slice(0, -1), BETWEEN_ACCOUNTS, ...IN_BUTTONS.slice(-1)];
}
