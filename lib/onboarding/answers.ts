import { z } from "zod";

import type { ExpenseCategory } from "@/lib/finance/categories";

/** Monthly income brackets on the onboarding slider, lowest first. Amounts are in the person's own currency. */
export const INCOME_BRACKETS = ["under_2k", "2k_5k", "5k_10k", "10k_20k", "over_20k"] as const;
export type IncomeBracket = (typeof INCOME_BRACKETS)[number];

export const MONEY_PLACES = ["bank", "mobile_wallet", "cash"] as const;
export type MoneyPlace = (typeof MONEY_PLACES)[number];

export const INVEST_CHOICES = ["yes", "planning", "no"] as const;
export type InvestChoice = (typeof INVEST_CHOICES)[number];

export const REMINDER_STRENGTHS = ["gentle", "persistent", "wont_let_go"] as const;
export type ReminderStrength = (typeof REMINDER_STRENGTHS)[number];

/**
 * What people can pick to keep an eye on, and the built-in category each one
 * lands in. Groceries and eating out share Food, and data shares Utilities,
 * until the redesign's own category list replaces the built-in one.
 */
export const BUDGET_PICKS = {
  groceries: { label: "Groceries", category: "Food" },
  transport: { label: "Transport", category: "Transport" },
  eating: { label: "Eating out", category: "Food" },
  rent: { label: "Rent", category: "Rent & home" },
  utilities: { label: "Utilities", category: "Utilities" },
  data: { label: "Data & airtime", category: "Utilities" },
} as const satisfies Record<string, { label: string; category: ExpenseCategory }>;
export type BudgetPick = keyof typeof BUDGET_PICKS;
const BUDGET_PICK_KEYS = Object.keys(BUDGET_PICKS) as [BudgetPick, ...BudgetPick[]];

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const checkIn = z.strictObject({ enabled: z.boolean(), time });

export const onboardingAnswersSchema = z.strictObject({
  /** What Alfred calls them, the first question. Empty or left out when they skip it. */
  preferredName: z.string().trim().max(80).optional(),
  /** The money they use day to day, the first question. Older clients leave it out. */
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  incomeBracket: z.enum(INCOME_BRACKETS),
  /** Set when they typed an exact amount instead of using the slider. */
  incomeAmount: z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/).refine((value) => Number(value) > 0).nullable(),
  moneyPlaces: z.array(z.enum(MONEY_PLACES)).min(1).max(3).refine((list) => new Set(list).size === list.length),
  investChoice: z.enum(INVEST_CHOICES),
  budgets: z.array(z.enum(BUDGET_PICK_KEYS)).max(BUDGET_PICK_KEYS.length).refine((list) => new Set(list).size === list.length),
  checkIns: z.strictObject({ morning: checkIn, afternoon: checkIn, evening: checkIn }),
  reminderStrength: z.enum(REMINDER_STRENGTHS),
});
export type OnboardingAnswers = z.infer<typeof onboardingAnswersSchema>;

/** The bracket an exact monthly amount falls in. */
export function bracketFor(amount: number): IncomeBracket {
  if (amount < 2000) return "under_2k";
  if (amount < 5000) return "2k_5k";
  if (amount < 10000) return "5k_10k";
  if (amount < 20000) return "10k_20k";
  return "over_20k";
}

/**
 * The categories to keep track of from what they picked, with no limit: a limit
 * only ever comes from them. Picks that share a category count once.
 */
export function trackedCategories(picks: readonly BudgetPick[]): ExpenseCategory[] {
  return [...new Set(picks.map((pick) => BUDGET_PICKS[pick].category))];
}

/** What someone told Alfred when they joined, as kept on their profile. */
export type SetupFacts = {
  onboarded: boolean;
  incomeBracket: IncomeBracket | null;
  incomeAmount: string | null;
  moneyPlaces: MoneyPlace[];
  investChoice: InvestChoice | null;
};

const BRACKET_WORDS: Record<IncomeBracket, string> = {
  under_2k: "under 2k",
  "2k_5k": "2k to 5k",
  "5k_10k": "5k to 10k",
  "10k_20k": "10k to 20k",
  over_20k: "over 20k",
};
const PLACE_WORDS: Record<MoneyPlace, string> = { bank: "a bank account", mobile_wallet: "a mobile wallet", cash: "cash" };
const INVEST_WORDS: Record<InvestChoice, string> = {
  yes: "they invest.",
  planning: "not yet, but they plan to.",
  no: "they don't invest. Don't bring investing up unless they do.",
};

/** The onboarding answers as lines for Alfred's instructions. Empty when they told Alfred nothing. */
export function setupLines(facts: SetupFacts | undefined, currency: string): string[] {
  if (!facts) return [];
  const lines: string[] = [];
  if (facts.incomeAmount) lines.push(`Monthly income: ${currency} ${facts.incomeAmount}.`);
  else if (facts.incomeBracket) lines.push(`Monthly income: roughly ${currency} ${BRACKET_WORDS[facts.incomeBracket]}.`);
  const places = facts.moneyPlaces.map((place) => PLACE_WORDS[place]);
  if (places.length) lines.push(`Keeps money in ${places.length > 1 ? `${places.slice(0, -1).join(", ")} and ${places[places.length - 1]}` : places[0]}.`);
  if (facts.investChoice) lines.push(`Investing: ${INVEST_WORDS[facts.investChoice]}`);
  return lines.length ? ["What the user told you when they joined. Use it to size advice and read their payments; don't recite it back:", ...lines] : [];
}

/** Whether the Invest tab and investing content should show. */
export function showsInvesting(choice: InvestChoice | null): boolean {
  return choice !== "no";
}
