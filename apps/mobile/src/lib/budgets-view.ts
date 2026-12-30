import { brief, figure, MONTHS } from './money';
import { daysLeft, type Budget, type Tracked } from './overview-view';

export const monthOnly = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1];

/** The share at which Alfred warns that a budget is nearly used. */
const NEARLY = 0.8;

export function inOrder(budgets: readonly Budget[], ended: boolean): Budget[] {
  const rank = (budget: Budget) => (budget.spentMinor > budget.budgetMinor ? 0 : !ended && budget.spentMinor >= budget.budgetMinor * NEARLY ? 1 : 2);
  return [...budgets].sort((a, b) => rank(a) - rank(b) || a.category.localeCompare(b.category));
}

export function daysText(month: string, today: string): string {
  const days = daysLeft(month, today);
  return days > 0 ? `${days} ${days === 1 ? 'day' : 'days'} left` : 'Month ended';
}

export function budgetHero(budget: Budget): { over: boolean; number: string; cents: string; caption: string; label: string } {
  const over = budget.spentMinor > budget.budgetMinor;
  const minor = Math.abs(budget.remainingMinor);
  const caption = `${over ? 'over' : 'left'} in ${monthOnly(budget.period)}`;
  return { over, ...figure(minor), caption, label: `${brief(minor, budget.currency)} ${caption}` };
}

export const leftToCopy = (before: readonly Budget[], now: readonly Budget[]) => before.filter((budget) => !now.some((item) => item.category === budget.category));

export function notCopied(categories: readonly string[], asked: number): string {
  if (categories.length === asked) return 'Couldn’t copy them. Try again.';
  const names = categories.length > 1 ? `${categories.slice(0, -1).join(', ')} and ${categories[categories.length - 1]}` : categories[0];
  return `${names} didn’t copy.`;
}

export type NoBudgets = { title: string; text: string | null; copyFrom: string | null };

export function noBudgets({ month, today, before, ever }: { month: string; today: string; before: readonly Budget[]; ever: boolean }): NoBudgets {
  const title = ever ? `No budgets for ${monthOnly(month)}` : 'No budgets yet';
  if (month < today.slice(0, 7)) return { title: `No budgets for ${monthOnly(month)}`, text: null, copyFrom: null };
  if (before.length) return { title, text: `Keep ${monthOnly(before[0].period)}’s, or start again.`, copyFrom: monthOnly(before[0].period) };
  return { title, text: 'Alfred tells you when one is nearly used up.', copyFrom: null };
}

/** One suggestion at a time; the next comes up once it's answered. */
export function splitTracked(tracked: readonly Tracked[]): { offer: (Tracked & { offerMinor: number }) | null; rest: Tracked[] } {
  const offer = tracked.find((item): item is Tracked & { offerMinor: number } => !!item.offerMinor) ?? null;
  return { offer, rest: tracked.filter((item) => item !== offer) };
}

const SWIPE = 50;

export const isSideways = (dx: number, dy: number) => Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 2;
export const swipedBy = (dx: number, dy: number): -1 | 0 | 1 => (Math.abs(dx) < SWIPE || !isSideways(dx, dy) ? 0 : dx > 0 ? -1 : 1);
