import { dateOf, isNew, START, TODAY } from './clock.mjs';
import { counted } from './payments.mjs';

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

/** `MilestonesHome` in lib/milestones. Null when the person turned Milestones off. */
export function milestonesHome(world) {
  if (!world.settings.milestones) return null;
  const today = world.logging.status === 'on' ? counted(world.payments).filter((row) => row.date === TODAY).slice(0, 5) : [];
  return {
    progress: world.milestones,
    loggedForYou: today.map(({ id, description, category, type, amount, currency }, index) => ({ id, description, category, type, amount, currency, time: `${6 - index}:14 PM` })),
  };
}

export function checkInToday({ milestones }) {
  const day = milestones.week.find((item) => item.date === TODAY);
  if (day.done) return;
  day.done = true;
  milestones.daysThisWeek += 1;
  milestones.totalDays += 1;
  milestones.goalReached = milestones.daysThisWeek >= 3;
}

export const routes = {
  'GET /api/milestones': ({ world }) => ({ ok: true, ownerId: world.ownerId, milestones: milestonesHome(world) }),
  'POST /api/milestones': ({ world }) => {
    checkInToday(world);
    return { ok: true };
  },
  'GET /api/checkins': () => ({ ok: true, pending: null }),
};
