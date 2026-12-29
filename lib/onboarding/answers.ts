import { z } from "zod";

import type { ExpenseCategory } from "@/lib/finance/categories";

export const INCOME_BRACKETS = ["under_2k", "2k_5k", "5k_10k", "10k_20k", "over_20k"] as const;
export type IncomeBracket = (typeof INCOME_BRACKETS)[number];

export const MONEY_PLACES = ["bank", "mobile_wallet", "cash"] as const;
export type MoneyPlace = (typeof MONEY_PLACES)[number];

export const INVEST_CHOICES = ["yes", "planning", "no"] as const;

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
  preferredName: z.string().trim().min(1).max(80),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  incomeBracket: z.enum(INCOME_BRACKETS).nullish(),
  incomeAmount: z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/).refine((value) => Number(value) > 0).nullish(),
  moneyPlaces: z.array(z.enum(MONEY_PLACES)).min(1).max(3).refine((list) => new Set(list).size === list.length).nullish(),
  investChoice: z.enum(INVEST_CHOICES).nullish(),
  budgets: z.array(z.enum(BUDGET_PICK_KEYS)).max(BUDGET_PICK_KEYS.length).refine((list) => new Set(list).size === list.length).nullish(),
  checkIns: z.strictObject({ morning: checkIn, afternoon: checkIn, evening: checkIn }),
});
export type OnboardingAnswers = z.infer<typeof onboardingAnswersSchema>;

export function bracketFor(amount: number): IncomeBracket {
  if (amount < 2000) return "under_2k";
  if (amount < 5000) return "2k_5k";
  if (amount < 10000) return "5k_10k";
  if (amount < 20000) return "10k_20k";
  return "over_20k";
}

export function trackedCategories(picks: readonly BudgetPick[]): ExpenseCategory[] {
  return [...new Set(picks.map((pick) => BUDGET_PICKS[pick].category))];
}

export type SetupFacts = {
  onboarded: boolean;
  incomeBracket: IncomeBracket | null;
  incomeAmount: string | null;
  moneyPlaces: MoneyPlace[];
};

const BRACKET_WORDS: Record<IncomeBracket, string> = {
  under_2k: "under 2k",
  "2k_5k": "2k to 5k",
  "5k_10k": "5k to 10k",
  "10k_20k": "10k to 20k",
  over_20k: "over 20k",
};
const PLACE_WORDS: Record<MoneyPlace, string> = { bank: "a bank account", mobile_wallet: "a mobile wallet", cash: "cash" };

export function setupLines(facts: SetupFacts | undefined, currency: string): string[] {
  if (!facts) return [];
  const lines: string[] = [];
  if (facts.incomeAmount) lines.push(`Monthly income: ${currency} ${facts.incomeAmount}.`);
  else if (facts.incomeBracket) lines.push(`Monthly income: roughly ${currency} ${BRACKET_WORDS[facts.incomeBracket]}.`);
  const places = facts.moneyPlaces.map((place) => PLACE_WORDS[place]);
  if (places.length) lines.push(`Keeps money in ${places.length > 1 ? `${places.slice(0, -1).join(", ")} and ${places[places.length - 1]}` : places[0]}.`);
  return lines.length ? ["What the user told you when they joined. Use it to size advice and read their payments; don't recite it back:", ...lines] : [];
}
