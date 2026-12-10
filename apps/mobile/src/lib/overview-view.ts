/**
 * What the Dashboard, Activity and Budgets tabs show, worked out from GET /api/overview the way the web's
 * Home (app/dashboard/home.tsx), Activity and Budgets pages work it out. No React Native or Expo imports,
 * so the root vitest suite can check it against the server's own types and rules.
 */
import { brief, dayName, money, MONTHS, shortDate, SHORT_MONTHS, signed, whole, wholeBrief } from './money';

export type LedgerRow = {
  id: string;
  date: string;
  type: 'income' | 'expense';
  minor: number;
  amount: string;
  currency: string;
  category: string;
  description: string;
  paymentMethod: string;
};
/** Money moved between two of the person's own accounts: never income, spending or money put aside. */
export type TransferRow = Omit<LedgerRow, 'type'> & { type: 'transfer'; from: string; to: string };
export type ActivityRow = LedgerRow | TransferRow;

export type TransactionPage = { rows: ActivityRow[]; total: number; nextCursor: string | null; version: string; queryKey: string; categories: string[]; methods?: string[] };

export type Budget = { budgetId: string; period: string; category: string; amount: string; currency: string; spentMinor: number; budgetMinor: number; remainingMinor: number };
/** A category they keep an eye on with no limit this month. */
export type Tracked = { category: string; spentMinor: number; offerMinor: number | null; offerShown: boolean; weekMinor?: number };
export type MonthFigures = { month: string; label: string; spent: number; income: number; aside: number };
export type DayTotal = { date: string; spent: number; income: number };

/** The body of GET /api/overview (lib/web/app-overview.ts). Money is in minor units. */
export type Overview = {
  today: string;
  currency: string;
  budgets: Budget[];
  tracked: Tracked[];
  monthly: MonthFigures[];
  monthCategories: Record<string, { category: string; minor: number }[]>;
  dayTotals: DayTotal[];
  hasPayments: boolean;
  firstPage: TransactionPage;
};

/** Savings and Investment are money put aside: shown as "Not spending", never counted as spent. */
const NOT_SPENDING = new Set(['Savings', 'Investment']);
export const isSpending = (row: { type: string; category: string }) => row.type === 'expense' && !NOT_SPENDING.has(row.category);
export const isPutAside = (row: { type: string; category: string }) => row.type === 'expense' && NOT_SPENDING.has(row.category);

export function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, index - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
/** "December 2026". */
export const monthName = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
const shortMonth = (month: string) => SHORT_MONTHS[Number(month.slice(5, 7)) - 1];

/* Dashboard */

/** "Where it went" names this many categories, then folds the rest into "Everything else". */
const NAMED = 3;
const RECENT = 6;
const CHART_MONTHS = 6;
/** The web draws each half of a day bar 26px tall at most, 4px for any money, 2px for none. */
const BAR_HEIGHT = 26;

export function monthTotals(overview: Overview, month: string): { income: number; spent: number } {
  const found = overview.monthly.find((item) => item.month === month);
  return { income: found?.income ?? 0, spent: found?.spent ?? 0 };
}

export type DayBar = { day: number; when: 'past' | 'today' | 'future'; income: number; spent: number };

/**
 * One bar a day: money in above the line, money out below, each as a share of the bar's full height.
 * Each side is scaled to its own biggest day, so one payday doesn't flatten every day's spending.
 */
export function dayBars(month: string, today: string, totals: DayTotal[]): DayBar[] {
  const [year, index] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const byDay = new Map(totals.filter((item) => item.date.startsWith(month)).map((item) => [Number(item.date.slice(8, 10)), item]));
  const days = [...byDay.values()];
  const most = { spent: Math.max(0, ...days.map((item) => item.spent)), income: Math.max(0, ...days.map((item) => item.income)) };
  const height = (side: 'spent' | 'income', minor: number) => (minor > 0 ? Math.max(4, Math.round((minor / most[side]) * BAR_HEIGHT)) : 2) / BAR_HEIGHT;
  const now = today.slice(0, 7) === month ? Number(today.slice(8, 10)) : month < today.slice(0, 7) ? count + 1 : 0;
  return Array.from({ length: count }, (_, i) => {
    const day = i + 1;
    const item = byDay.get(day);
    return { day, when: day > now ? 'future' : day === now ? 'today' : 'past', income: height('income', item?.income ?? 0), spent: height('spent', item?.spent ?? 0) };
  });
}

export type Slice = { label: string; minor: number; rest: boolean };

/** The month's three biggest categories, then everything else in one. */
export function whereItWent(overview: Overview, month: string): Slice[] {
  const categories = overview.monthCategories[month] ?? [];
  const rest = categories.slice(NAMED).reduce((sum, item) => sum + item.minor, 0);
  return [
    ...categories.slice(0, NAMED).map((item) => ({ label: item.category, minor: item.minor, rest: false })),
    ...(rest > 0 ? [{ label: 'Everything else', minor: rest, rest: true }] : []),
  ];
}

export type Compared =
  | { kind: 'empty'; before: string }
  | { kind: 'rows'; before: string; spent: number; spentBefore: number; rows: (Slice & { previous: number; change: string; direction: 'up' | 'down' | 'same' })[]; most: number };

/** This month's categories beside the month before: what went up and what went down. */
export function compared(overview: Overview, month: string): Compared {
  const previousMonth = shiftMonth(month, -1);
  const before = MONTHS[Number(previousMonth.slice(5, 7)) - 1];
  const spentBefore = monthTotals(overview, previousMonth).spent;
  const beforeCategories = overview.monthCategories[previousMonth] ?? [];
  if (!spentBefore && !beforeCategories.length) return { kind: 'empty', before };
  const slices = whereItWent(overview, month);
  const named = new Set(slices.filter((slice) => !slice.rest).map((slice) => slice.label));
  const previousOf = (slice: Slice) => slice.rest
    ? beforeCategories.filter((item) => !named.has(item.category)).reduce((sum, item) => sum + item.minor, 0)
    : beforeCategories.find((item) => item.category === slice.label)?.minor ?? 0;
  const rows = slices.map((slice) => {
    const previous = previousOf(slice);
    const change = slice.minor - previous;
    return {
      ...slice,
      previous,
      change: change === 0 ? 'Same' : signed(change > 0 ? '+' : '−', `${overview.currency} ${whole(change)}`),
      direction: change > 0 ? 'up' as const : change < 0 ? 'down' as const : 'same' as const,
    };
  });
  return { kind: 'rows', before, spent: monthTotals(overview, month).spent, spentBefore, rows, most: Math.max(1, ...rows.flatMap((row) => [row.minor, row.previous])) };
}

export type LastMonths =
  | { kind: 'empty' }
  | { kind: 'months'; months: { month: string; label: string; income: number; spent: number; current: boolean }[]; most: number; kept: string; keptDown: boolean };

/** Money in beside money out for the six months up to the one shown, and what was kept on average. */
export function lastMonths(overview: Overview, month: string): LastMonths {
  const months = Array.from({ length: CHART_MONTHS }, (_, index) => shiftMonth(month, index - CHART_MONTHS + 1)).map((value) => ({
    month: value,
    label: shortMonth(value),
    ...monthTotals(overview, value),
    current: value === month,
  }));
  const counted = months.filter((row) => row.income || row.spent);
  if (counted.length < 2) return { kind: 'empty' };
  const kept = Math.round(counted.reduce((sum, row) => sum + row.income - row.spent, 0) / counted.length);
  return {
    kind: 'months',
    months,
    most: Math.max(1, ...months.flatMap((row) => [row.income, row.spent])),
    kept: kept < 0 ? signed('−', money(Math.abs(kept), overview.currency)) : money(kept, overview.currency),
    keptDown: kept < 0,
  };
}

/** The month's budgets, over-budget ones first so they're seen, then the rest by name. */
export function monthBudgets(overview: Overview, month: string): Budget[] {
  return overview.budgets
    .filter((budget) => budget.period === month && budget.currency === overview.currency)
    .sort((a, b) => Number(b.spentMinor > b.budgetMinor) - Number(a.spentMinor > a.budgetMinor) || a.category.localeCompare(b.category));
}

/** How a budget stands: "GHS 120.00 over" or "GHS 80.00 left", and how full its bar is. */
export function budgetLine(budget: Budget, currency: string) {
  const over = budget.spentMinor > budget.budgetMinor;
  return {
    over,
    fill: budget.budgetMinor > 0 ? Math.min(1, budget.spentMinor / budget.budgetMinor) : 1,
    state: over ? `${brief(budget.spentMinor - budget.budgetMinor, currency)} over` : `${brief(budget.remainingMinor, currency)} left`,
    of: `${brief(budget.spentMinor, currency)} of ${brief(budget.budgetMinor, '').trim()}`,
  };
}

/** Tracked categories show only for this month: what went on each so far. Budgets already set leave them out. */
export function watching(overview: Overview, month: string): Tracked[] {
  if (month !== overview.today.slice(0, 7)) return [];
  const limited = new Set(monthBudgets(overview, month).map((budget) => budget.category));
  return overview.tracked.filter((item) => !limited.has(item.category));
}

/** Budgets and tracked categories nobody has spent on yet fit on one line instead of a column of empty bars. */
export const budgetsReady = (budgets: Budget[], tracked: Tracked[]) =>
  budgets.length + tracked.length > 0 && budgets.every((budget) => budget.spentMinor === 0) && tracked.every((item) => item.spentMinor === 0 && !item.offerMinor);

/** The latest payments whatever the month, newest first, without moves between their own accounts. */
export const recentPayments = (overview: Overview): LedgerRow[] =>
  overview.firstPage.rows.filter((row): row is LedgerRow => row.type !== 'transfer').slice(0, RECENT);

/** The earliest month the Dashboard can go back to: a year of figures. */
export const firstDashboardMonth = (overview: Overview) => overview.monthly[0]?.month ?? overview.today.slice(0, 7);

/** The earliest month with a budget, or this one. */
export const firstBudgetMonth = (overview: Overview) =>
  overview.budgets.reduce((low, item) => (item.period < low ? item.period : low), overview.today.slice(0, 7));

/** Days left in the month, counting today, or 0 once it's over. */
export function daysLeft(month: string, today: string): number {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  if (month < today.slice(0, 7)) return 0;
  if (month > today.slice(0, 7)) return last;
  return last - Number(today.slice(8, 10)) + 1;
}

/** "Today", "Yesterday" or "9 Dec", for a short list. */
export function recentDay(date: string, today: string): string {
  const name = dayName(date, today);
  return name === 'Today' || name === 'Yesterday' ? name : `${Number(date.slice(8, 10))} ${shortMonth(date)}`;
}

/* Activity */

export type ActivityShow = 'all' | 'expense' | 'aside' | 'income' | 'transfer';
export const ACTIVITY_SHOWS: readonly (readonly [ActivityShow, string])[] = [
  ['all', 'All'],
  ['expense', 'Spending'],
  ['aside', 'Savings & investments'],
  ['income', 'Income'],
  ['transfer', 'Between your accounts'],
];
export type ActivityQuery = { show: ActivityShow; search: string };

const query = (params: Record<string, string>) =>
  Object.entries(params).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');

/** The plain list, every payment newest first: the overview's own first page. */
export const isPlainQuery = (activity: ActivityQuery) => activity.show === 'all' && !activity.search.trim();

/** GET /api/overview/transactions for an Activity search, newest first, from the cursor if there is one. */
export function activityPath(activity: ActivityQuery, cursor: string | null): string {
  const params: Record<string, string> = { range: 'all', tx_q: activity.search.trim(), tx_type: activity.show, tx_category: 'all', tx_sort: 'date-desc' };
  if (cursor) params.cursor = cursor;
  return `/api/overview/transactions?${query(params)}`;
}

/** A day's money in less its spending; money put aside and moves between accounts count for nothing. */
export const dayNet = (rows: ActivityRow[]) => rows.reduce((net, row) => net + (row.type === 'income' ? row.minor : isSpending(row) ? -row.minor : 0), 0);

export type ActivityDay = { date: string; name: string; shortDate: string | null; net: string; rows: ActivityRow[] };

/** Rows under their day, newest first as they come, each day with its net: "Total +GHS 40.00". */
export function activityDays(rows: ActivityRow[], today: string, currency: string): ActivityDay[] {
  const days: { date: string; rows: ActivityRow[] }[] = [];
  for (const row of rows) {
    const last = days.at(-1);
    if (last?.date === row.date) last.rows.push(row);
    else days.push({ date: row.date, rows: [row] });
  }
  return days.map((day) => {
    const name = dayName(day.date, today);
    const net = dayNet(day.rows);
    return { ...day, name, shortDate: name === 'Today' || name === 'Yesterday' ? shortDate(day.date) : null, net: `Total ${signed(net >= 0 ? '+' : '−', brief(Math.abs(net), currency))}` };
  });
}

export const paidWith = (row: ActivityRow) => row.paymentMethod.trim() || 'Manual / cash';
export const rowTitle = (row: ActivityRow) => row.description || row.category;
export const rowSubtitle = (row: ActivityRow) => (row.type === 'transfer' ? 'Between accounts transfer' : `${row.category} · ${paidWith(row)}`);

/** Money in is green, money out red, a move between their own accounts blue; money put aside stays plain and unsigned. */
export function rowAmount(row: ActivityRow): { text: string; tone: 'in' | 'out' | 'moved' | 'aside' } {
  if (row.type === 'transfer') return { text: money(row.minor, row.currency), tone: 'moved' };
  if (isPutAside(row)) return { text: money(row.minor, row.currency), tone: 'aside' };
  return row.type === 'income' ? { text: signed('+', money(row.minor, row.currency)), tone: 'in' } : { text: signed('−', money(row.minor, row.currency)), tone: 'out' };
}

/** The lines under a payment opened from the list. */
export function rowDetail(row: ActivityRow, today: string): [string, string][] {
  if (row.type === 'transfer') return [['From', row.from], ['To', row.to], ['When', dayName(row.date, today)]];
  return [['Category', row.category], ['Paid with', paidWith(row)], ['When', dayName(row.date, today)], ['Name', rowTitle(row)]];
}

/** This month's money in and out, whole units: "+GHS 9,800" and "−GHS 2,340". */
export function activityMonth(overview: Overview): { income: string; spent: string } {
  const { income, spent } = monthTotals(overview, overview.today.slice(0, 7));
  return { income: signed('+', `${overview.currency} ${wholeBrief(income)}`), spent: signed('−', `${overview.currency} ${wholeBrief(spent)}`) };
}

/* Budgets */

/** GET /api/overview/transactions for one category's spending, newest first. */
export function budgetPaymentsPath(category: string, cursor: string | null): string {
  const params: Record<string, string> = { range: 'all', tx_type: 'expense', tx_cats: JSON.stringify([category]) };
  if (cursor) params.cursor = cursor;
  return `/api/overview/transactions?${query(params)}`;
}

/** A page's payments in the month. Newest first, so a page reaching back before the month is the last needed. */
export function budgetPage(rows: ActivityRow[], month: string): { found: LedgerRow[]; done: boolean } {
  return {
    found: rows.filter((row): row is LedgerRow => row.type !== 'transfer' && row.date.startsWith(month)),
    done: rows.some((row) => row.date < `${month}-01`),
  };
}
