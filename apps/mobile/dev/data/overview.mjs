import { budgets, tracked } from './budgets.mjs';
import { MONTH, TODAY } from './clock.mjs';
import { milestonesHome } from './milestones.mjs';
import { counted, isSpending, page } from './payments.mjs';

const YEAR = Array.from({ length: 12 }, (_, back) => new Date(Date.UTC(Number(MONTH.slice(0, 4)), Number(MONTH.slice(5, 7)) - 12 + back, 1)).toISOString().slice(0, 7));
const sum = (rows) => rows.reduce((total, row) => total + row.minor, 0);

export function overview(world) {
  const rows = counted(world.payments);
  const inMonth = (month) => rows.filter((row) => row.date.startsWith(month));
  const totals = (some) => ({ spent: sum(some.filter(isSpending)), income: sum(some.filter((row) => row.type === 'income')) });
  const days = [...new Set(rows.map((row) => row.date))].sort();
  const categories = (month) => {
    const by = {};
    for (const row of inMonth(month).filter(isSpending)) by[row.category] = (by[row.category] ?? 0) + row.minor;
    return Object.entries(by).map(([category, minor]) => ({ category, minor })).sort((a, b) => b.minor - a.minor);
  };
  const first = rows.at(-1)?.date.slice(0, 7) ?? MONTH;
  const months = YEAR.filter((month) => month >= first);
  return {
    today: TODAY,
    currency: 'GHS',
    budgets: budgets(world),
    tracked: tracked(world),
    monthly: months.map((month) => ({
      month,
      label: new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
      ...totals(inMonth(month)),
      aside: sum(inMonth(month).filter((row) => row.type === 'expense' && !isSpending(row))),
    })),
    monthCategories: Object.fromEntries(months.map((month) => [month, categories(month)])),
    dayTotals: days.map((date) => ({ date, ...totals(rows.filter((row) => row.date === date)) })),
    hasPayments: rows.length > 0,
    firstPage: page(world.payments),
    milestones: milestonesHome(world),
  };
}

export const routes = {
  'GET /api/overview': ({ world }) => ({ ok: true, ownerId: world.ownerId, overview: overview(world) }),
};
