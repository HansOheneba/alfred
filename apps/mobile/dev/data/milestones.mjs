import { dateOf, isNew, START, TODAY } from './clock.mjs';

/** Same shape as `Milestones` in lib/milestones/progress.ts. */
export function seed(scenario) {
  if (scenario === 'off') return null;
  const progress = one(scenario);
  const item = (id, description, category, amount, time) => ({ id, description, category, type: 'expense', amount, currency: 'GHS', time });
  const loggedForYou = ['nothing', 'one-step', 'empty'].includes(scenario) ? [] : [item('1', 'Chop Bar', 'Food', '96.00', '1:14 PM'), item('2', 'Bolt', 'Transport', '48.00', '8:40 AM'), item('3', 'MTN MoMo', 'Data', '20.00', '8:05 AM')];
  return { progress, loggedForYou };
}

function one(scenario) {
  const monday = (new Date(START).getUTCDay() + 6) % 7;
  const done = scenario === 'goal' ? [5, 3, 0].map(dateOf) : scenario === 'broken' ? [3].map(dateOf) : !isNew(scenario) ? [1, 2, 3, 4, 5].map(dateOf) : scenario === 'empty' ? [] : scenario === 'first-day' ? [TODAY] : [0, 1, 3, 4, 5].map(dateOf).filter((_, index) => [0, 1, 3, 4, 5][index] <= monday);
  const week = Array.from({ length: 7 }, (_, index) => dateOf(monday - index)).map((date) => ({ date, done: done.includes(date) }));
  const daysThisWeek = done.length;
  const old = !isNew(scenario) && scenario !== 'broken';
  const badge = (id, name, earnedOn, progress, target) => ({ id, name, earnedOn, progress: earnedOn ? target : progress, target, isNew: ['badge', 'badges'].includes(scenario) && id === 'checkins_7' });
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
  'GET /api/milestones': ({ world }) => ({ ok: true, ownerId: world.ownerId, milestones: world.milestones }),
  'POST /api/milestones': ({ world }) => check(world),
};
export const check = (world) => {
  const { progress } = world.milestones;
  const day = progress.week.find((one) => one.date === progress.today);
  if (!day.done) progress.daysThisWeek += 1;
  day.done = true;
  if (world.scenario === 'badges') Object.assign(progress.badges[2], { earnedOn: progress.today, isNew: true, progress: 4 }, (progress.streak = 4, {}));
  return { ok: true };
};
