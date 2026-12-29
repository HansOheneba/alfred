import { AUTOMATIC_CATEGORY } from "@/lib/finance/categories";
import { exampleAmount } from "@/lib/finance/example-money";


export type TrackedCategory = {
  category: string;
  offerShownAt: string | null;
  offerDismissedAt: string | null;
  suggested?: boolean;
};

export const chosenTracked = <T extends { suggested?: boolean }>(tracked: readonly T[]): T[] => tracked.filter((item) => !item.suggested);

export const NOT_SUGGESTED = ["Investment", "Savings", "Misc", "Fees", "Loan repayment", AUTOMATIC_CATEGORY.out];
export const suggestable = (category: string) => !NOT_SUGGESTED.includes(category);

export type OfferRow = { date: string; type: "income" | "expense"; category: string; minor: number; currency: string };

export const OFFER_MIN_DAYS = 7;
export const OFFER_MIN_SPENDS = 3;
export const OFFER_ENOUGH_SPENDS = 5;
const OFFER_MIN_WINDOW_DAYS = 7;
export const OFFER_QUIET_DAYS = 30;
export const OFFER_WINDOW_DAYS = 90;
const MONTH_DAYS = 30;

const dayNumber = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / 86_400_000;

export function cleanAmount(minor: number): number {
  const units = minor / 100;
  if (units < 1) return 100;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(units)) - 1);
  return Math.round(units / step) * step * 100;
}

export function offerResting(dismissedAt: string | null, today: string): boolean {
  if (!dismissedAt) return false;
  return dayNumber(today) - dayNumber(dismissedAt.slice(0, 10)) < OFFER_QUIET_DAYS;
}

export function budgetOffer(input: {
  tracked: TrackedCategory;
  rows: readonly OfferRow[];
  currency: string;
  today: string;
  hasLimit: boolean;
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
  if (spends.length < (days >= OFFER_MIN_DAYS ? OFFER_MIN_SPENDS : OFFER_ENOUGH_SPENDS)) return null;
  const total = spends.reduce((sum, row) => sum + row.minor, 0);
  return cleanAmount((total / window) * MONTH_DAYS);
}

export const offerAmount = (minor: number, currency: string) => `${currency} ${Math.round(minor / 100).toLocaleString("en-US")}`;

export const offerText = (category: string, minor: number, currency: string) =>
  `You spend about ${offerAmount(minor, currency)} a month on ${category}. Make that your budget?`;

export function weekSpend(rows: readonly OfferRow[], category: string, currency: string, today: string): number {
  const from = dayNumber(today) - 7;
  return rows
    .filter((row) => row.type === "expense" && row.category === category && row.currency === currency && row.date <= today && dayNumber(row.date) > from && row.minor > 0)
    .reduce((sum, row) => sum + row.minor, 0);
}

export function suggestionText(category: string, monthlyMinor: number, currency: string, weekMinor = 0): string {
  const name = category.toLowerCase();
  const amount = (minor: number) => exampleAmount(Math.round(minor / 100), currency);
  const asked = `Want a monthly ${name} budget of ${amount(monthlyMinor)}?`;
  return weekMinor > 0 ? `You've spent ${amount(weekMinor)} on ${name} this week. ${asked}` : asked;
}

export type TrackedCard = { category: string; spentMinor: number; offerMinor: number | null; offerShown: boolean;  weekMinor?: number };

export function trackedCards(input: {
  tracked: readonly TrackedCategory[];
  rows: readonly OfferRow[];
  limited: ReadonlySet<string>;
  currency: string;
  today: string;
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
