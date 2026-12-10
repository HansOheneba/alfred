import { plain, whole } from './money';

/** Four round amounts from the current one up, in steps that suit its size. */
export function quickAmounts(minor: number): number[] {
  const base = Math.round(minor / 100);
  if (base <= 0) return [100, 200, 500, 1000];
  const step = base >= 5000 ? 500 : base >= 1000 ? 100 : base >= 200 ? 100 : 50;
  const start = Math.max(step, Math.round(base / step) * step);
  return [start, start + step, start + 2 * step, start + 3 * step];
}

/** What the amount field starts with: the budget's limit, an offered amount in whole units, or nothing. */
export const startAmount = (start: { budgetMinor: number } | { offerMinor: number } | null) =>
  start === null ? '' : 'budgetMinor' in start ? plain(start.budgetMinor).replace(/,/g, '') : String(Math.round(start.offerMinor / 100));

/** "You spend about GHS 240 a month on Food. Make that your budget?" */
export const offerText = (category: string, minor: number, currency: string) =>
  `You spend about ${currency} ${whole(minor)} a month on ${category}. Make that your budget?`;

/** An offered limit as POST /api/budgets takes it. */
export const offerAmount = (minor: number) => (minor / 100).toFixed(2);
