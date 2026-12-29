import { counted, isSpending } from './payments.mjs';
import { idOf, MONTH } from './clock.mjs';

/** How much of each budget December has used: one over, one near, the rest fine. */
const USED = { Food: 1.09, Transport: 0.94, Utilities: 0.62, Subscriptions: 0.53, Personal: 0.41 };
const FIRST_DAY = { Food: 80000 };

const before = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
const spentOn = (rows, category, month) => counted(rows).filter((row) => isSpending(row) && row.category === category && row.date.startsWith(month)).reduce((sum, row) => sum + row.minor, 0);

export function seed(scenario, world) {
  if (['empty', 'one-step', 'income'].includes(scenario)) return { limits: [], offers: [] };
  if (scenario === 'first-day') return { limits: Object.entries(FIRST_DAY).map(([category, minor]) => ({ category, minor, period: MONTH })), offers: [] };
  const limits = Object.entries(USED).flatMap(([category, used]) => {
    const minor = Math.round(spentOn(world.payments, category, MONTH) / used / 1000) * 1000;
    return [MONTH, before(MONTH)].map((period) => ({ category, minor, period }));
  });
  return { limits, offers: [{ category: 'People', offerMinor: 35000 }] };
}

export const budgets = (world) =>
  world.budgets.limits.map(({ category, minor, period }) => {
    const spentMinor = spentOn(world.payments, category, period);
    return { budgetId: idOf(`${category} ${period}`), period, category, amount: (minor / 100).toFixed(2), currency: 'GHS', spentMinor, budgetMinor: minor, remainingMinor: minor - spentMinor };
  });

export const tracked = (world) => world.budgets.offers.map(({ category, offerMinor }) => ({ category, spentMinor: spentOn(world.payments, category, MONTH), offerMinor, offerShown: true }));

const settled = (world, category) => {
  world.budgets.offers = world.budgets.offers.filter((item) => item.category !== category);
  world.chat.closeOffer(category);
};

export const routes = {
  'POST /api/budgets': ({ world, body }) => {
    const period = body.period ?? MONTH;
    const { limits } = world.budgets;
    const minor = Math.round(Number(body.amount) * 100);
    const found = limits.find((item) => item.category === body.category && item.period === period);
    if (found) found.minor = minor;
    else limits.push({ category: body.category, minor, period });
    settled(world, body.category);
    return { ok: true };
  },
  'DELETE /api/budgets': ({ world, body }) => {
    world.budgets.limits = world.budgets.limits.filter((item) => idOf(`${item.category} ${item.period}`) !== body.budgetId);
    return { ok: true };
  },
  'PATCH /api/budgets/tracked': ({ world, body }) => {
    settled(world, body.category);
    return { ok: true };
  },
};
