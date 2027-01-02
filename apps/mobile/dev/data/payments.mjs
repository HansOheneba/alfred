import { at, dateOf, idOf, isNew, MONTH, TODAY } from './clock.mjs';

const MOMO = 'MTN MoMo';
const BANK = 'Ecobank';
const CASH = '';

/** What repeats: [name, category, paid with, cedis, days of the month]. */
const MONTHLY = [
  ['Rent', 'Rent & home', BANK, 1400, [1]],
  ['ECG prepaid', 'Utilities', MOMO, 180, [3, 18]],
  ['Ghana Water', 'Utilities', MOMO, 74, [9]],
  ['MTN data bundle', 'Subscriptions', MOMO, 99, [2]],
  ['Showmax', 'Subscriptions', BANK, 60, [12]],
  ['Bolt to Osu', 'Transport', MOMO, 32, [2, 5, 9, 12, 16, 19, 23, 26]],
  ['Trotro', 'Transport', CASH, 9, [1, 4, 7, 8, 11, 14, 15, 18, 21, 22, 25]],
  ['Fuel', 'Transport', BANK, 250, [6, 20]],
  ['Lunch at Chop Bar', 'Food', CASH, 45, [1, 3, 4, 8, 10, 11, 15, 17, 18, 22, 24]],
  ['Groceries at Makola', 'Food', CASH, 186, [5, 13, 21]],
  ['Waakye', 'Food', CASH, 25, [2, 7, 9, 14, 16, 23, 26]],
  ['Pharmacy', 'Personal', MOMO, 68, [10]],
  ['Haircut', 'Personal', CASH, 50, [19]],
  ['Mum', 'People', MOMO, 300, [4]],
  ['Church harvest', 'Church', CASH, 100, [6, 20]],
  ['Drinks with Kojo', 'Social', MOMO, 140, [12]],
  ['MoMo fee', 'Fees', MOMO, 3.5, [4, 13]],
  ['Susu', 'Savings', MOMO, 400, [5]],
];
const EARNED = [
  ['Salary', 'Salary', BANK, 5200, [1]],
  ['Logo for a client', 'Side work', MOMO, 850, [14]],
];
const DECEMBER = [
  ['Christmas hampers', 'People', MOMO, 420, 22],
  ['Christmas lunch', 'Food', BANK, 380, 25],
  ['Taxi to Kasoa', 'Transport', CASH, 85, 25],
  ['Fabric for Christmas', 'Personal', MOMO, 260, 13],
];

const minorOf = (cedis) => Math.round(cedis * 100);

export function row(name, over) {
  const minor = over.minor;
  return { id: idOf(name), currency: 'GHS', amount: (minor / 100).toFixed(2), paymentMethod: CASH, ...over };
}

function months() {
  const [year, month] = MONTH.split('-').map(Number);
  return Array.from({ length: 6 }, (_, back) => new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7));
}

function history() {
  const rows = [];
  months().forEach((month, back) => {
    const add = (type, [description, category, paymentMethod, cedis], day) => {
      const date = `${month}-${String(day).padStart(2, '0')}`;
      if (date > TODAY) return;
      const swing = 1 + (((day * 7 + back * 5) % 9) - 4) / 40;
      const fixed = ['Rent', 'Salary', 'Susu', 'Showmax', 'MTN data bundle'].includes(description);
      rows.push(row(`${description} ${date}`, { type, date, description, category, paymentMethod, minor: minorOf(fixed ? cedis : Math.round(cedis * swing)), ...(paymentMethod === CASH ? {} : { receipt: text(date, clockOf(description, day), paymentMethod) }) }));
    };
    for (const item of MONTHLY) for (const day of item[4]) add('expense', item, day);
    for (const item of EARNED) for (const day of item[4]) add('income', item, day);
    if (month.endsWith('-12')) for (const item of DECEMBER) add('expense', item, item[4]);
  });
  return rows;
}

/** The same time of day for the same payment every time. */
function clockOf(description, day) {
  const minutes = 7 * 60 + ((description.length * 97 + day * 53) % 660);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** What the server knows about a payment that came from a text. A card hold isn't final yet. `day` is a date, or how many days back. */
const text = (day, time, sourceLabel, status = 'confirmed') => ({
  kind: 'payment', accountLabel: null, occurredAt: typeof day === 'string' ? `${day}T${time}:00.000Z` : at(day, time), status, sourceLabel, principalMinor: 0, feeMinor: 0, taxMinor: 0, balanceBeforeMinor: null, balanceAfterMinor: null, links: [], imported: false, sourceMissing: false,
});

/** Newest first within a day. These carry the states a normal payment doesn't have. The server never sends `removed`. */
const RECENT = () => [
  row('no-reason-out', { type: 'expense', date: dateOf(0), description: 'Kwame Boateng', category: 'Money out', paymentMethod: MOMO, minor: 12000, uncategorized: true, receipt: text(0, '18:28', 'MoMo') }),
  { ...row('pending', { type: 'expense', date: dateOf(0), description: 'Shell Airport', category: 'Transport', paymentMethod: BANK, minor: 20000, receipt: text(0, '17:40', 'Ecobank', 'hold') }), id: `accounting:${idOf('pending')}` },
  row('no-reason-in', { type: 'income', date: dateOf(1), description: 'Efua Sarpong', category: 'Money in', paymentMethod: MOMO, minor: 25000, uncategorized: true, receipt: text(1, '18:16', 'MoMo') }),
  row('transfer', { type: 'transfer', date: dateOf(1), description: 'Ecobank to MTN MoMo', category: 'Transfer', paymentMethod: BANK, minor: 50000, from: BANK, to: MOMO, occurredAt: at(1, '12:05') }),
  row('removed', { type: 'expense', date: dateOf(2), description: 'Bolt charged twice', category: 'Transport', paymentMethod: MOMO, minor: 3200, removed: true }),
  row('transfer-2', { type: 'transfer', date: dateOf(4), description: 'MTN MoMo to Susu box', category: 'Transfer', paymentMethod: MOMO, minor: 40000, from: MOMO, to: 'Susu box', occurredAt: at(4, '09:12') }),
];

const FIRST = () => [
  row('first-lunch', { type: 'expense', date: dateOf(0), description: 'Lunch at Chop Bar', category: 'Food', minor: 4500 }),
  row('first-bolt', { type: 'expense', date: dateOf(0), description: 'Bolt to Osu', category: 'Transport', paymentMethod: MOMO, minor: 3200 }),
];

export function seed(scenario) {
  if (scenario === 'empty') return [];
  if (isNew(scenario)) return FIRST();
  const when = (item) => item.occurredAt ?? item.receipt?.occurredAt ?? '';
  return [...RECENT(), ...history()].sort((a, b) => b.date.localeCompare(a.date) || when(b).localeCompare(when(a)));
}

export const counted = (rows) => rows.filter((item) => !item.removed && item.type !== 'transfer');
const NOT_SPENDING = new Set(['Savings', 'Investment']);
export const isSpending = (item) => item.type === 'expense' && !NOT_SPENDING.has(item.category);

const SIZE = 15;
const SHOWS = {
  all: () => true,
  expense: isSpending,
  aside: (item) => item.type === 'expense' && !isSpending(item),
  income: (item) => item.type === 'income',
  transfer: (item) => item.type === 'transfer',
};
const list = (params, name) => JSON.parse(params.get(name) ?? '[]');

export function page(rows, params = new URLSearchParams()) {
  const search = (params.get('tx_q') ?? '').toLowerCase();
  const categories = list(params, 'tx_cats');
  const paid = list(params, 'tx_paid');
  const day = params.get('tx_day');
  const from = Number(params.get('cursor') ?? 0);
  const found = rows.filter(
    (item) =>
      (params.has('removed') || !item.removed) &&
      SHOWS[params.get('tx_type') ?? 'all'](item) &&
      (!day || item.date === day) &&
      (!categories.length || categories.includes(item.category)) &&
      (!paid.length || paid.includes(item.paymentMethod || 'Manual / cash')) &&
      `${item.description} ${item.category} ${item.amount}`.toLowerCase().includes(search),
  );
  return {
    rows: found.slice(from, from + SIZE),
    total: found.length,
    nextCursor: from + SIZE < found.length ? String(from + SIZE) : null,
    version: '1',
    queryKey: params.toString(),
    categories: [...new Set(rows.map((item) => item.category).filter(Boolean))].sort(),
    methods: [...new Set(rows.map((item) => item.paymentMethod || 'Manual / cash'))].sort(),
  };
}

const missing = [404, { ok: false, text: 'That payment isn’t there any more.' }];

export const routes = {
  'GET /api/overview/transactions': ({ world, url }) => ({ ok: true, ownerId: world.ownerId, page: page(world.payments, url.searchParams) }),
  'POST /api/transactions': ({ world, body }) => {
    const added = row(body.requestId, { type: body.transactionType, date: body.date ?? TODAY, description: body.description, category: body.category, paymentMethod: body.paymentMethod ?? '', minor: minorOf(Number(body.amount)) });
    world.payments.unshift(added);
    return { ok: true, transaction: { transactionId: added.id } };
  },
  'PATCH /api/transactions': ({ world, body }) => {
    const found = world.payments.find((item) => item.id === body.transactionId);
    if (!found) return missing;
    const { amount, transactionType, ...changes } = body.changes;
    Object.assign(found, changes, amount ? { amount, minor: minorOf(Number(amount)) } : {}, transactionType ? { type: transactionType } : {});
    if (changes.category) delete found.uncategorized;
    return { ok: true, transaction: found };
  },
  'DELETE /api/transactions': ({ world, body }) => {
    const found = world.payments.find((item) => item.id === body.transactionId && !item.removed);
    const inChat = world.chat.removeReceipt(body.transactionId);
    if (!found && !inChat) return missing;
    if (found) found.removed = true;
    return { ok: true };
  },
};
