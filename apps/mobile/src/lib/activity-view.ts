import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type CustomCategory, type Kind } from './categories';
import { dayName } from './money';
import { isEditable } from './payment-edit';
import { activityDays, paidWith, type ActivityDay, type ActivityQuery, type ActivityRow, type ActivityShow, type LedgerRow } from './overview-view';

const NO_CATEGORY = ['Money out', 'Money in'];
export const ADD_CATEGORY = 'Add category';
export const isNamed = (category: string) => category.trim() !== '' && !NO_CATEGORY.includes(category);

export const needsCategory = (row: ActivityRow) => row.type !== 'transfer' && !isPending(row) && (row.uncategorized === true || !isNamed(row.category));
export const isPending = (row: ActivityRow) => row.type !== 'transfer' && row.receipt?.status === 'hold';

const CASH = 'Cash';
const paidName = (method: string) => (method === 'Manual / cash' ? CASH : method);
export const paidLabel = (row: ActivityRow) => paidName(paidWith(row));

export const activityTitle = (row: ActivityRow) => (row.type === 'transfer' ? 'Transfer' : row.description || (needsCategory(row) ? 'Payment' : row.category));

export function activitySubtitle(row: ActivityRow): string {
  if (row.type === 'transfer') return `${row.from} to ${row.to}`;
  if (isPending(row)) return 'Pending';
  return needsCategory(row) ? paidLabel(row) : `${row.category} · ${paidLabel(row)}`;
}

/** While more pages wait, the last day may be cut short, so it has no total yet. */
export function shownDays(rows: ActivityRow[], today: string, currency: string, more: boolean): (Omit<ActivityDay, 'net'> & { net: string | null })[] {
  const days = activityDays(rows, today, currency);
  return days.map((day, index) => (more && index === days.length - 1 ? { ...day, net: null } : day));
}

export type ActivityFilters = { show: ActivityShow; categories: string[]; paid: string[] };
export const NO_FILTERS: ActivityFilters = { show: 'all', categories: [], paid: [] };

export const SHOW_CHOICES: readonly (readonly [ActivityShow, string])[] = [
  ['all', 'Everything'],
  ['expense', 'Spending'],
  ['income', 'Income'],
  ['aside', 'Savings & investments'],
  ['transfer', 'Between accounts'],
];

export const NO_CATEGORY_LABEL = 'No category';

export function filterCategories(used: readonly string[]): string[] {
  const named = used.filter(isNamed);
  return used.some((item) => NO_CATEGORY.includes(item)) ? [NO_CATEGORY_LABEL, ...named] : named;
}

export const filterWays = (methods: readonly string[]) => [...new Set(methods.map(paidName))];

export const toggled = (items: readonly string[], item: string) => (items.includes(item) ? items.filter((other) => other !== item) : [...items, item]);

export function activityQuery(filters: ActivityFilters, search: string, methods: readonly string[]): ActivityQuery {
  return {
    show: filters.show,
    search,
    categories: filters.categories.flatMap((item) => (item === NO_CATEGORY_LABEL ? NO_CATEGORY : [item])),
    paid: filters.paid.flatMap((item) => {
      const found = methods.filter((method) => paidName(method) === item);
      return found.length ? found : [item];
    }),
  };
}

export type FilterChip = { key: string; label: string; without: ActivityFilters };

export function filterChips(filters: ActivityFilters): FilterChip[] {
  const show = SHOW_CHOICES.find(([value]) => value === filters.show && value !== 'all');
  return [
    ...(show ? [{ key: 'show', label: show[1], without: { ...filters, show: 'all' as const } }] : []),
    ...filters.categories.map((item) => ({ key: `category ${item}`, label: item, without: { ...filters, categories: toggled(filters.categories, item) } })),
    ...filters.paid.map((item) => ({ key: `paid ${item}`, label: item, without: { ...filters, paid: toggled(filters.paid, item) } })),
  ];
}

export function nothingText(filters: number, search: string): string {
  const typed = search.trim();
  if (typed) return filters ? `No “${typed}” with ${filters === 1 ? 'this filter' : 'these filters'}.` : `No payments match “${typed}”.`;
  return `No payments fit ${filters === 1 ? 'this filter' : filters === 2 ? 'both filters' : 'these filters'}.`;
}

export const BETWEEN_ACCOUNTS = 'Between my accounts';
const FIRST_CHOICES: Record<Kind, readonly string[]> = {
  expense: ['Food', 'Transport', 'People', 'Personal', 'Utilities', 'Social', 'Subscriptions', 'Misc'],
  income: ['Salary', 'Gift', 'Refund', 'Other'],
};

/** Choices the server files against the text itself. Anything else is an ordinary category change. */
export const isTextReason = (kind: Kind, choice: string) => choice === BETWEEN_ACCOUNTS || FIRST_CHOICES[kind].includes(choice) || (kind === 'income' && choice === 'Business');

export function reasonList(kind: Kind, custom: readonly CustomCategory[], current: string | null): { first: string[]; more: string[] } {
  const first = [...FIRST_CHOICES[kind]];
  const own = custom.filter((item) => item.type === kind).map((item) => item.name);
  const builtIn: readonly string[] = kind === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  const more = [...new Set([...own, ...builtIn])].filter((item) => !first.includes(item));
  const known = !current || !isNamed(current) || current === BETWEEN_ACCOUNTS || first.includes(current);
  return known ? { first, more } : { first: [current, ...first], more: more.filter((item) => item !== current) };
}

export type ReasonTarget = { transactionId: string } | { bankMessageId: string };

/** Null for a row the server worked out itself, like a fee, which nobody can file. */
export function reasonTarget(row: ActivityRow): ReasonTarget | null {
  if (isEditable(row)) return { transactionId: row.id };
  const bankMessageId = /^(?:transfer|accounting:bank):([^:]+)$/.exec(row.id)?.[1];
  return bankMessageId ? { bankMessageId } : null;
}

export const withCategory = (row: LedgerRow, category: string): LedgerRow => ({ ...row, category, uncategorized: undefined });

export function swapRow(rows: ActivityRow[], id: string, next: ActivityRow | null): ActivityRow[] {
  return next ? rows.map((row) => (row.id === id ? next : row)) : rows.filter((row) => row.id !== id);
}

export function payIcon(method: string): 'iphone' | 'banknote' | 'creditcard' | 'building.columns' {
  const name = method.toLowerCase();
  if (/momo|mobile|telecel|vodafone|airtel/.test(name)) return 'iphone';
  if (/cash/.test(name)) return 'banknote';
  return /card|visa/.test(name) ? 'creditcard' : 'building.columns';
}

export type ListPage = { rows: ActivityRow[]; total: number; nextCursor: string | null };
export type PageResult = { ok: true; page: ListPage } | { ok: false; stale: boolean; text: string };

/** Reads as far down again as the list already goes, so new records don't throw anyone back to the top. */
export async function readDownTo(read: (cursor: string | null) => Promise<PageResult>, count: number): Promise<PageResult> {
  const rows: ActivityRow[] = [];
  let cursor: string | null = null;
  for (;;) {
    const result: PageResult = await read(cursor);
    if (!result.ok) return result;
    rows.push(...result.page.rows);
    cursor = result.page.nextCursor;
    if (!cursor || !result.page.rows.length || rows.length >= count) return { ok: true, page: { rows, total: result.page.total, nextCursor: cursor } };
  }
}

const clock = (at: Date) => `${at.getHours() % 12 || 12}:${String(at.getMinutes()).padStart(2, '0')} ${at.getHours() < 12 ? 'AM' : 'PM'}`;

export function whenText(row: ActivityRow, today: string): string {
  const day = dayName(row.date, today);
  const at = row.type !== 'transfer' && row.receipt?.occurredAt ? new Date(row.receipt.occurredAt) : null;
  return at && !Number.isNaN(at.getTime()) ? `${day}, ${clock(at)}` : day;
}
