import { exampleAmount } from "@/lib/finance/example-money";

/**
 * Budgets come from real spending. Once a category has enough payments behind it, Alfred offers
 * one monthly budget for it, sized from that spending: never guessed from income, and never set
 * until they say so. Categories someone picked to keep track of show as cards on Budgets;
 * categories Alfred noticed on its own are only ever offered in chat.
 */

/** A category they keep an eye on, with no limit of its own unless a budget exists. */
export type TrackedCategory = {
  category: string;
  /** When Alfred offered a limit for it in chat; that happens once. */
  offerShownAt: string | null;
  /** When they said not now. */
  offerDismissedAt: string | null;
  /** True when Alfred started watching it for a suggestion; it has no card on Budgets or Home. */
  suggested?: boolean;
};

/** The categories they chose to keep track of themselves: the ones Budgets and Home show as cards. */
export const chosenTracked = <T extends { suggested?: boolean }>(tracked: readonly T[]): T[] => tracked.filter((item) => !item.suggested);

/** Money out that a monthly budget makes no sense for. */
export const NOT_SUGGESTED = ["Investment", "Savings", "Misc", "Fees", "Loan repayment"];
/** Whether Alfred may suggest a budget for a category on its own. */
export const suggestable = (category: string) => !NOT_SUGGESTED.includes(category);

/** The payments the offer reads: amounts in minor units. */
export type OfferRow = { date: string; type: "income" | "expense"; category: string; minor: number; currency: string };

/** About a week of logging: this many days between their first saved payment and today... */
export const OFFER_MIN_DAYS = 7;
/** ...with at least this many spends in the category. */
export const OFFER_MIN_SPENDS = 3;
/** Or enough entries in the category on their own, however new the account. */
export const OFFER_ENOUGH_SPENDS = 5;
/** The fewest days a monthly figure is worked out over, so a busy first day isn't multiplied by thirty. */
const OFFER_MIN_WINDOW_DAYS = 7;
/** After a "not now", the offer stays away this long. */
export const OFFER_QUIET_DAYS = 30;
/** The most recent days the monthly figure is worked out from. */
export const OFFER_WINDOW_DAYS = 90;
const MONTH_DAYS = 30;

const dayNumber = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / 86_400_000;

/** Two significant figures, in whole units: 237 → 240, 1,483 → 1,500, 45 → 45. */
export function cleanAmount(minor: number): number {
  const units = minor / 100;
  if (units < 1) return 100;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(units)) - 1);
  return Math.round(units / step) * step * 100;
}

/** True while a "not now" is under 30 days old. */
export function offerResting(dismissedAt: string | null, today: string): boolean {
  if (!dismissedAt) return false;
  return dayNumber(today) - dayNumber(dismissedAt.slice(0, 10)) < OFFER_QUIET_DAYS;
}

/**
 * The limit to offer for a tracked category, as a clean monthly amount in minor
 * units, or null when there isn't enough spending yet, it already has a limit
 * this month, or they said not now in the last 30 days.
 */
export function budgetOffer(input: {
  tracked: TrackedCategory;
  rows: readonly OfferRow[];
  currency: string;
  today: string;
  /** Whether a budget for this category exists this month. */
  hasLimit: boolean;
  /** Their first saved payment, when the rows passed are only recent ones. */
  firstDate?: string | null;
}): number | null {
  const { tracked, currency, today } = input;
  if (input.hasLimit || offerResting(tracked.offerDismissedAt, today)) return null;
  const mine = input.rows.filter((row) => row.currency === currency && row.date <= today);
  const first = input.firstDate ?? mine.reduce<string | null>((low, row) => (low === null || row.date < low ? row.date : low), null);
  if (!first) return null;
  const days = dayNumber(today) - dayNumber(first);
  const window = Math.min(OFFER_WINDOW_DAYS, Math.max(OFFER_MIN_WINDOW_DAYS, days));
  const from = dayNumber(today) - window;
  const spends = mine.filter((row) => row.type === "expense" && row.category === tracked.category && dayNumber(row.date) > from && row.minor > 0);
  // After about a week of logging, three spends are enough; before that, a category needs five of its own.
  if (spends.length < (days >= OFFER_MIN_DAYS ? OFFER_MIN_SPENDS : OFFER_ENOUGH_SPENDS)) return null;
  const total = spends.reduce((sum, row) => sum + row.minor, 0);
  return cleanAmount((total / window) * MONTH_DAYS);
}

/** "PLN 240", the way the offer says the amount. */
export const offerAmount = (minor: number, currency: string) => `${currency} ${Math.round(minor / 100).toLocaleString("en-US")}`;

/** "You spend about PLN 240 a month on Food. Make that your budget?" */
export const offerText = (category: string, minor: number, currency: string) =>
  `You spend about ${offerAmount(minor, currency)} a month on ${category}. Make that your budget?`;

/** What went on a category in the last seven days, today included. */
export function weekSpend(rows: readonly OfferRow[], category: string, currency: string, today: string): number {
  const from = dayNumber(today) - 7;
  return rows
    .filter((row) => row.type === "expense" && row.category === category && row.currency === currency && row.date <= today && dayNumber(row.date) > from && row.minor > 0)
    .reduce((sum, row) => sum + row.minor, 0);
}

/**
 * Alfred's suggestion in chat, in the person's own currency: "You've spent GH₵850 on food this week.
 * Want a monthly food budget of GH₵3,500?" Without a week's figure it only asks.
 */
export function suggestionText(category: string, monthlyMinor: number, currency: string, weekMinor = 0): string {
  const name = category.toLowerCase();
  const amount = (minor: number) => exampleAmount(Math.round(minor / 100), currency);
  const asked = `Want a monthly ${name} budget of ${amount(monthlyMinor)}?`;
  return weekMinor > 0 ? `You've spent ${amount(weekMinor)} on ${name} this week. ${asked}` : asked;
}

/** What one tracked category shows: what went on it this month, and a limit to offer if there's one. */
export type TrackedCard = { category: string; spentMinor: number; offerMinor: number | null; offerShown: boolean; /** What went on it in the last seven days, for the chat suggestion. */ weekMinor?: number };

/** Tracked categories with no limit this month, as cards. Ones with a budget show as budgets instead. */
export function trackedCards(input: {
  tracked: readonly TrackedCategory[];
  rows: readonly OfferRow[];
  /** Categories with a budget this month. */
  limited: ReadonlySet<string>;
  currency: string;
  today: string;
  /** Their first saved payment, when the rows passed are only recent ones. */
  firstDate?: string | null;
}): TrackedCard[] {
  const month = input.today.slice(0, 7);
  return input.tracked
    .filter((item) => !input.limited.has(item.category))
    .map((item) => ({
      category: item.category,
      spentMinor: input.rows
        .filter((row) => row.type === "expense" && row.category === item.category && row.currency === input.currency && row.date.startsWith(month))
        .reduce((sum, row) => sum + row.minor, 0),
      offerMinor: budgetOffer({ tracked: item, rows: input.rows, currency: input.currency, today: input.today, hasLimit: false, firstDate: input.firstDate }),
      offerShown: item.offerShownAt !== null,
      weekMinor: weekSpend(input.rows, item.category, input.currency, input.today),
    }))
    .sort((a, b) => a.category.localeCompare(b.category));
}
