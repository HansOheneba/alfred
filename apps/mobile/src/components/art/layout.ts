export type BadgeId = 'first_week' | 'checkins_7' | 'streak_4';
export type Day = { done: boolean };

const DAYS_IN_WEEK = 7;
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Each stretch of neighbouring done days, first and last included. */
export function joinedDays(days: readonly Day[]): { from: number; to: number }[] {
  const runs: { from: number; to: number }[] = [];
  days.forEach(({ done }, index) => {
    if (!done) return;
    const last = runs.at(-1);
    if (last?.to === index - 1) last.to = index;
    else runs.push({ from: index, to: index });
  });
  return runs;
}

/** From the first day's centre to the last's, as shares of the way from Monday's centre to Sunday's. */
export function stretchOf({ from, to }: { from: number; to: number }): { left: `${number}%`; right: `${number}%` } {
  const gaps = DAYS_IN_WEEK - 1;
  return { left: `${(from / gaps) * 100}%`, right: `${((gaps - to) / gaps) * 100}%` };
}

export function daysSaid(days: readonly Day[]): string {
  const names = DAY_NAMES.filter((_, index) => days[index]?.done);
  if (names.length === 0) return 'No check-ins this week';
  if (names.length === DAYS_IN_WEEK) return 'Checked in every day this week';
  const last = names.at(-1);
  return `Checked in ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${last}` : last}`;
}

/** Lays a square over the middle of its parent without taking up room. */
export const centred = (size: number) => ({ position: 'absolute', left: '50%', top: '50%', width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }) as const;
