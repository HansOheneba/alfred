/** The API's shapes, from lib/milestones/progress.ts and store.ts. */
export type BadgeId = 'first_week' | 'checkins_7' | 'streak_4';
export type Badge = { id: BadgeId; name: string; earnedOn: string | null; progress: number; target: number; isNew: boolean };
export type Milestones = {
  today: string;
  week: { date: string; done: boolean }[];
  daysThisWeek: number;
  goalReached: boolean;
  streak: number;
  best: number;
  totalDays: number;
  badges: Badge[];
};
export type LoggedForYou = { id: string; description: string; category: string; type: 'income' | 'expense'; amount: string; currency: string; time: string };
export type MilestonesHome = { progress: Milestones; loggedForYou: LoggedForYou[] };

export const WEEKLY_GOAL = 3;

const BADGES: Record<BadgeId, { short: string; unit: string; days: number; earned: string }> = {
  first_week: { short: 'First Week', unit: 'day', days: 1, earned: 'You checked in on 3 days in one week.' },
  checkins_7: { short: '7 Check-ins', unit: 'check-in', days: 1, earned: 'You’ve checked in 7 times.' },
  streak_4: { short: '4 in a Row', unit: 'week', days: 7, earned: 'You’ve hit your goal every week.' },
};

const count = (n: number, unit: string) => `${n} ${n === 1 ? unit : `${unit}s`}`;

/** Null when the person switched Milestones off, or the server doesn't send them yet. */
export function milestonesOf(overview: object): MilestonesHome | null {
  const home = (overview as { milestones?: MilestonesHome | null }).milestones;
  if (!home?.progress?.week || !home.progress.badges) return null;
  return { progress: { ...home.progress, badges: home.progress.badges.filter((badge) => Object.hasOwn(BADGES, badge.id)) }, loggedForYou: home.loggedForYou ?? [] };
}

export const todayIndex = ({ week, today }: Milestones) => week.findIndex((day) => day.date === today);

/** Today's place in the week while it still needs a check-in. */
export function openDay(progress: Milestones): number | null {
  const { week } = progress;
  const index = todayIndex(progress);
  return index < 0 || week[index].done ? null : index;
}

export function streakWords(progress: Milestones): { title: string; sub: string } {
  const { daysThisWeek, streak, best } = progress;
  const days = `${count(daysThisWeek, 'day')} this week`;
  const run = `${count(streak, 'week')} in a row`;
  if (daysThisWeek === WEEKLY_GOAL && openDay(progress) === null) return { title: 'Goal reached', sub: streak > 1 ? `${days}, ${run}` : days };
  if (streak > 0) return { title: run, sub: days };
  const left = WEEKLY_GOAL - daysThisWeek;
  const aim = best > 0 ? 'start a new streak' : 'reach your weekly goal';
  return daysThisWeek ? { title: days, sub: `${left} more to ${aim}` } : { title: 'A new week', sub: `${count(left, 'day')} to ${aim}` };
}

export function streakFigure({ streak, daysThisWeek }: Milestones): { number: number; label: string } {
  return streak > 0 ? { number: streak, label: `${streak === 1 ? 'week' : 'weeks'} in a row` } : { number: daysThisWeek, label: `${daysThisWeek === 1 ? 'day' : 'days'} this week` };
}

export const daysWords = ({ daysThisWeek }: Milestones) => count(daysThisWeek, 'day');

export function nextBadgeWords(badges: Badge[]): string | null {
  const [next] = badges
    .filter((badge) => !badge.earnedOn)
    .map(({ id, target, progress }) => ({ left: target - progress, ...BADGES[id] }))
    .sort((a, b) => a.left * a.days - b.left * b.days);
  return next ? `${count(next.left, next.unit)} to the next one` : null;
}

export const badgeName = ({ id }: Badge) => BADGES[id].short;
export const badgeEarnedWords = ({ id }: Badge) => BADGES[id].earned;
export const badgeState = ({ earnedOn, isNew, progress, target }: Badge) => (earnedOn ? (isNew ? 'New' : 'Earned') : `${progress} of ${target}`);

/**
 * The next badge to celebrate, and the ones this phone has now celebrated. With nothing kept yet, badges from
 * before this week count as celebrated, so an update doesn't replay old ones.
 */
export function newBadge(badges: Badge[], seen: BadgeId[] | null): { badge: Badge | null; seen: BadgeId[] } {
  const earned = badges.filter((badge) => badge.earnedOn);
  const known = seen ?? earned.filter((badge) => !badge.isNew).map(({ id }) => id);
  const badge = earned.find(({ id }) => !known.includes(id)) ?? null;
  return { badge, seen: badge ? [...known, badge.id] : known };
}

export type BadgeStore = { getItemAsync: (key: string) => Promise<string | null>; setItemAsync: (key: string, value: string) => Promise<void> };

let turn: Promise<unknown> = Promise.resolve();

/** Kept before it is shown, one call at a time, so a badge can't come up twice. */
export function takeNewBadge(store: BadgeStore, ownerId: string, badges: Badge[]): Promise<Badge | null> {
  const key = `alfred.badges.${ownerId}`;
  const taken = turn.then(async () => {
    const kept = await store.getItemAsync(key);
    const next = newBadge(badges, kept === null ? null : (JSON.parse(kept) as BadgeId[]));
    if (next.badge || kept === null) await store.setItemAsync(key, JSON.stringify(next.seen));
    return next.badge;
  }).catch(() => null);
  turn = taken;
  return taken;
}
