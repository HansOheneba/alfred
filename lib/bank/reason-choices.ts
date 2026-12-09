/** What a payment from a text can be, in button order. Free of server code, so Chat and Activity offer the same list. */
export const OUT_CHOICES = ["Food", "Transport", "People", "Personal", "Utilities", "Social", "Subscriptions", "Misc"] as const;
export const IN_CHOICES = ["Salary", "Business", "Gift", "Refund", "Other"] as const;
/** Income buttons, in order. Business is left off; its place in IN_CHOICES keeps buttons already sent meaning what they said. */
export const IN_BUTTONS: readonly (typeof IN_CHOICES)[number][] = ["Salary", "Gift", "Refund", "Other"];
/** The answer for money moving between the person's own accounts, on every button that offers it. */
export const BETWEEN_ACCOUNTS = "Between my accounts";

/** Every reason a logged text can be changed to. Money in: Salary, Gift, Refund, Between my accounts, Other. Money out: the spending categories, then Between my accounts. */
export function reasonChoices(direction: "in" | "out"): readonly string[] {
  return direction === "out" ? [...OUT_CHOICES, BETWEEN_ACCOUNTS] : [...IN_BUTTONS.slice(0, -1), BETWEEN_ACCOUNTS, ...IN_BUTTONS.slice(-1)];
}
