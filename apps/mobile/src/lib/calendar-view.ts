import { SHORT_MONTHS } from './money';
import { shiftMonth, shortMonthName, type DayTotal } from './overview-view';

/** What a page shows: a whole month, or one day of it. */
export type Period = { month: string; day: string | null };

const DAYS_IN_WEEK = 7;
const DAY_MS = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);

export const monthPeriod = (month: string): Period => ({ month, day: null });
export const dayPeriod = (day: string): Period => ({ month: day.slice(0, 7), day });

/** The month's days from the first Monday on or before the 1st. Null fills the days outside it. */
export function monthGrid(month: string): (string | null)[] {
  const before = (new Date(at(`${month}-01`)).getUTCDay() + 6) % DAYS_IN_WEEK;
  const count = (at(`${shiftMonth(month, 1)}-01`) - at(`${month}-01`)) / DAY_MS;
  const cells = Math.ceil((before + count) / DAYS_IN_WEEK) * DAYS_IN_WEEK;
  return Array.from({ length: cells }, (_, index) => {
    const day = index - before + 1;
    return day < 1 || day > count ? null : `${month}-${String(day).padStart(2, '0')}`;
  });
}

export const yearMonths = (year: string) => SHORT_MONTHS.map((name, index) => ({ name, month: `${year}-${String(index + 1).padStart(2, '0')}` }));

type Range = { first: string; today: string };

const shiftDay = (day: string, by: number) => new Date(at(day) + by * DAY_MS).toISOString().slice(0, 10);

/** The month or day next to this one, or null past either end. `first` is the first month. */
export function nextPeriod({ month, day }: Period, by: -1 | 1, { first, today }: Range): Period | null {
  if (day) {
    const next = shiftDay(day, by);
    return next < `${first}-01` || next > today ? null : dayPeriod(next);
  }
  const next = shiftMonth(month, by);
  return next < first || next > today.slice(0, 7) ? null : monthPeriod(next);
}

/** As short as the switcher needs: 29 Dec, or Dec 2026. */
export const periodName = ({ month, day }: Period) => (day ? `${Number(day.slice(8, 10))} ${SHORT_MONTHS[Number(day.slice(5, 7)) - 1]}` : shortMonthName(month));

export function dayFigures(totals: readonly DayTotal[], day: string): { spent: number; income: number } {
  const found = totals.find((item) => item.date === day);
  return { spent: found?.spent ?? 0, income: found?.income ?? 0 };
}
