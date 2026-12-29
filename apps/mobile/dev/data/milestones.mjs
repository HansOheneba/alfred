import { dateOf, isNew, START, TODAY } from './clock.mjs';

/** Same shape as `Milestones` in lib/milestones/progress.ts. */
export function seed(scenario) {
  const monday = (new Date(START).getUTCDay() + 6) % 7;
  const done = scenario === 'empty' ? [] : scenario === 'first-day' ? [TODAY] : [0, 1, 3, 4, 5].map(dateOf).filter((_, index) => [0, 1, 3, 4, 5][index] <= monday);
  const week = Array.from({ length: 7 }, (_, index) => dateOf(monday - index)).map((date) => ({ date, done: done.includes(date) }));
  const daysThisWeek = done.length;
  const old = !isNew(scenario);
  const badge = (id, name, earnedOn, progress, target) => ({ id, name, earnedOn, progress: earnedOn ? target : progress, target, isNew: false });
  return {
    today: TODAY,
    week,
    daysThisWeek,
    goalReached: daysThisWeek >= 3,
    streak: old ? 3 : 0,
    best: old ? 3 : 0,
    totalDays: old ? 14 : daysThisWeek,
    badges: [
      badge('first_week', 'First Week', old ? dateOf(16) : null, daysThisWeek, 3),
      badge('checkins_7', '7 Check-ins', old ? dateOf(10) : null, daysThisWeek, 7),
      badge('streak_4', '4 Weeks in a Row', null, old ? 3 : 0, 4),
    ],
    chip: old ? { text: '3 weeks in a row', tone: 'accent' } : null,
  };
}

export const routes = {
  'GET /api/milestones': ({ world }) => ({ ok: true, on: world.settings.milestones, milestones: world.milestones }),
  'POST /api/milestones': () => ({ ok: true }),
};
