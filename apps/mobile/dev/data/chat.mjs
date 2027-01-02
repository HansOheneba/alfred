import { randomUUID } from 'node:crypto';

import { dateOf, idOf, MONTH, now, spoken, START, TODAY } from './clock.mjs';
import { routes as logging } from './logging.mjs';
import { checkInToday } from './milestones.mjs';
import { row } from './payments.mjs';

const saved = (item, amount, category, name) => ({ transactionId: name ? idOf(name) : randomUUID(), item, amount, currency: 'GHS', category, date: TODAY });
const spending = [['Groceries', 64000, 9], ['Transport', 31500, 14], ['Eating out', 28050, 11], ['Utilities', 18000, 2], ['Data', 9900, 4], ['Gifts', 5000, 1], ['Other', 2500, 2]];
const drawn = (style, by, over = {}) => ({
  kind: 'chart', title: 'Where it went', subtitle: 'This month', style, by, measure: 'spending', currency: 'GHS', totalMinor: spending.reduce((sum, [, minor]) => sum + minor, 0),
  rows: spending.slice(0, 5).map(([label, minor, count]) => ({ label, minor, count, ask: `Show my ${label} payments this month` })), ...over,
});
const days = (extra) => Array.from({ length: 14 }, (_, index) => {
  const minor = [4500, 0, 12000, 7300, 2500, 18900, 6100, 0, 9400, 3000, 22000, 5200, 8800, 4100][index];
  return { label: spoken(13 - index).split(' ').slice(0, 2).join(' '), minor, count: minor ? 2 : 0, ask: `What did I spend on ${spoken(13 - index)}?`, ...extra?.(index) };
});

/** Say one of these names in chat and Alfred answers with it. `choices` are the answer buttons that come with a message. */
export const KINDS = {
  words: () => ({ text: 'Nothing spent yet today.' }),
  list: () => ({ text: 'Here’s today so far:\n• Lunch at Auntie Muni, GHS 45.00\n• Okada to Osu, GHS 12.00\n• Airtime, GHS 20.00\nAnything else?' }),
  telegram: () => ({ text: 'Good evening. Did you spend anything today?', channel: 'telegram' }),
  confirm: () => ({ text: `Save this?\nSpent: GHS 45.00 · Eating out · Lunch at Auntie Muni · ${spoken()}`, actionId: randomUUID() }),
  several: () => ({ text: `Save these 3 transactions?\n1. Spent: GHS 45.00 · Eating out · Lunch at Auntie Muni · ${spoken()}\n2. Spent: GHS 164.20 (paid USD 15.00) · Subscriptions · Music and video streaming for the whole family · ${spoken(1)}\n3. Money in: GHS 1,200.00 · Salary · ${spoken(1)}`, actionId: randomUUID() }),
  big: () => ({ text: `That's far more than you usually record. Is the amount right?\nSpent: GHS 4,500.00 · Rent · ${spoken()}`, actionId: randomUUID() }),
  category: () => {
    const actionId = randomUUID();
    return { text: `Bolt → Transport?\nSpent: GHS 32.00 · Transport · Bolt · ${spoken(1)}`, actionId, choices: [[{ label: 'Another category', choice: `m:${actionId}:c` }]] };
  },
  question: () => ({ text: 'Before I log okada, the lunch card is still open. Save it or drop it?', actionId: randomUUID() }),
  expired: () => ({ text: `Save this?\nSpent: GHS 18.00 · Data · MTN bundle · ${spoken(2)}`, cardExpired: true }),
  saved: () => ({ text: 'Saved. That’s GHS 57.00 today.', receipts: [saved('Lunch at Auntie Muni', '45.00', 'Eating out'), saved('Okada to Osu', '12.00', 'Transport')], ledgerChanged: true }),
  budget: () => ({ text: 'Your Groceries budget is GHS 800.00 a month.', receipts: [{ ...saved('Groceries budget, GHS 800.00 a month', '800.00', 'Groceries'), budget: { period: MONTH, previous: '600.00' } }], ledgerChanged: true }),
  offer: () => ({ text: 'You’ve spent on Transport three months running, about GHS 315.00 a month. Want a budget for it?', budgetOffer: { category: 'Transport', minor: 35000, currency: 'GHS', open: true } }),
  month: () => ({
    text: 'This month so far.',
    chart: {
      kind: 'month', currency: 'GHS', title: 'This month', span: `1 to ${spoken().split(' ').slice(0, 2).join(' ')}`, inMinor: 450000, outMinor: 158950,
      rows: [
        { label: 'Groceries', category: 'Groceries', minor: 64000, ask: 'Show my Groceries payments this month', budget: { spentMinor: 64000, budgetMinor: 80000 } },
        { label: 'Transport', category: 'Transport', minor: 31500, ask: 'Show my Transport payments this month', budget: { spentMinor: 31500, budgetMinor: 30000 } },
        { label: 'Eating out', category: 'Eating out', minor: 28050, ask: 'Show my Eating out payments this month' },
      ],
    },
  }),
  categories: () => ({ text: 'Groceries is the biggest so far.', chart: { kind: 'categories', currency: 'GHS', items: spending.map(([label, minor]) => ({ label, minor })) } }),
  bar: () => ({ text: 'Here’s this month against last.', chart: drawn('bar', 'category', { previousTotalMinor: 120000, previousLabel: 'Last month', otherCurrencies: ['USD'], rows: drawn().rows.map((row, index) => ({ ...row, previous: [52000, 36000, 12000, 18000, 2000][index] })) }) }),
  days: () => ({ text: 'Day by day, the last two weeks.', chart: drawn('bar', 'day', { title: 'Spending by day', subtitle: 'Last 14 days', totalMinor: 103800, rows: days() }) }),
  line: () => ({ text: 'A line of the last two weeks, beside the two before.', chart: drawn('line', 'day', { title: 'Spending by day', subtitle: 'Last 14 days', totalMinor: 103800, previousTotalMinor: 90000, previousLabel: '14 days before', rows: days((index) => ({ previous: 3000 + ((index * 3700) % 11000) })) }) }),
  donut: () => ({ text: 'Split by category.', chart: drawn('donut', 'category') }),
  table: () => ({ text: 'As a table.', chart: drawn('table', 'category') }),
  nothing: () => ({ text: 'Nothing there yet.', chart: drawn('bar', 'merchant', { title: 'Gifts by shop', totalMinor: 0, rows: [{ label: 'Gifts', minor: 0, count: 0 }] }) }),
  weekly: () => ({ text: 'Here’s your week. Groceries did most of the work.', weekly: { card: { weekOf: `${spoken(6).split(' ').slice(0, 2).join(' ')} to ${spoken()}`, title: 'A steady week', rows: [{ label: 'Out', value: 'GHS 412.00' }, { label: 'Biggest', value: 'Groceries, GHS 180.00' }, { label: 'Days logged', value: '5 of 7' }] } } }),
  quiet: () => ({ text: 'A quiet week, and that’s fine. Shall we start fresh tomorrow?', weekly: { fresh: true } }),
  checkin: () => ({ text: 'You’ve logged twice today already. Keep today’s check-ins?', checkinAsk: { date: dateOf(), slots: ['evening'] } }),
  week: () => ({ text: 'Two of three check-ins this week.', milestone: { kind: 'week', done: [dateOf(2), dateOf()], title: 'One more to go', sub: 'Check in once more by Sunday to reach your goal.', chip: { text: '2 weeks in a row', tone: 'accent' } } }),
  goal: () => ({ text: 'Weekly goal reached.', milestone: { kind: 'goal', badge: 'streak_4', title: 'Weekly goal reached', sub: 'Four weeks in a row. That’s a habit.', streak: 4 } }),
  announcement: () => ({ text: 'Alfred now answers faster in the mornings.\nTell us if anything looks off.', teamAnnouncement: { title: 'Quicker mornings' } }),
  whatsnew: () => ({ text: 'What’s new', teamAnnouncement: { title: 'What’s new in Alfred', updates: [{ icon: 'chat', heading: 'Chat on iPhone', line: 'Cards, charts and Undo, right in the app.' }, { icon: 'budgets', heading: 'Budget suggestions', line: 'Alfred offers one when a habit forms.' }, { icon: 'lock', heading: 'Private by default', line: '' }] } }),
  choices: () => ({ text: 'Which one was the GHS 20.00?', choices: [[{ label: 'Airtime', choice: 'c:airtime:r' }, { label: 'Data', choice: 'c:data' }], [{ label: 'See Activity', href: '/activity' }, { label: 'Link Telegram', href: '/settings/telegram' }]] }),
};

/**
 * A card for a payment Alfred read from a text. `ledger` is the payment it logged. `asks` names the row in payments.mjs
 * that still needs a category; the card takes its receipt from there.
 */
function notice({ text, asks, ledger, moved, always, choices, ...card }) {
  const id = randomUUID();
  return {
    text, clientId: `bank_notice_${id}`, ledgerChanged: Boolean(ledger ?? moved), paymentNotice: { bankMessageId: id, requiresPurpose: Boolean(asks) },
    notice: { source: 'momo', direction: 'out', currency: 'GHS', party: null, at: new Date(now()).toISOString(), ...card },
    ...(ledger ? { receipts: [saved(...ledger)] } : {}), ...(moved ? { moved } : {}), ...(always ? { always } : {}), ...(asks ? { asks } : {}), ...(choices ? { choices } : {}),
  };
}
const reasons = (names) => [names.map((label) => ({ label, choice: `n:${label}` }))];
const OUT = reasons(['Food', 'Transport', 'People', 'Personal', 'Utilities', 'Social', 'Subscriptions', 'Misc', 'Between my accounts']);
const IN = reasons(['Salary', 'Gift', 'Refund', 'Between my accounts', 'Other']);

export const NOTICES = {
  'notice-logged': () => notice({ text: 'Logged GHS 32.00 to Bolt · Transport.', amount: '32.00', party: 'Bolt', ledger: ['Bolt to Osu', '32.00', 'Transport'], always: { payee: 'Bolt', on: false } }),
  'notice-in': () => notice({ text: 'Logged GHS 850.00 from Yaw Darko · Side work.', direction: 'in', amount: '850.00', party: 'Yaw Darko', ledger: ['Logo for a client', '850.00', 'Side work'] }),
  'notice-fee': () => notice({ text: 'Logged GHS 300.00 to Mum · People.', amount: '300.00', party: 'Mum', fee: '3.00', ledger: ['Mum', '300.00', 'People'], always: { payee: 'Mum', on: true } }),
  'notice-transfer': () => notice({
    text: 'Moved GHS 500.00 from Ecobank to MTN MoMo · Transfer between your accounts.', source: 'ecobank', amount: '500.00', between: true,
    moved: { amount: '500.00', currency: 'GHS', from: { name: 'Ecobank', source: 'ecobank' }, to: { name: 'MTN MoMo', source: 'momo' }, fee: '5.00' },
  }),
  'notice-between': () => notice({ text: 'GHS 400.00 to Susu box · Transfer between your accounts.', amount: '400.00', party: 'Susu box', between: true }),
  'notice-hold': () => notice({ text: 'I picked up an outgoing payment alert for GHS 200.00 to Shell Airport. This is a card hold.', source: 'ecobank', amount: '200.00', party: 'Shell Airport', hold: true, ledger: ['Shell Airport', '200.00', 'Transport'] }),
  'notice-pending': () => notice({ text: 'GHS 75.00 to Melcom · Pending.', source: 'ecobank', amount: '75.00', party: 'Melcom', pending: true }),
  'notice-removed': () => ({ ...notice({ text: 'Logged GHS 32.00 to Bolt · Transport.', amount: '32.00', party: 'Bolt', ledger: ['Bolt charged twice', '32.00', 'Transport', 'removed'] }), receiptsGone: true, canPutBack: true }),
  'notice-reason-in': () => notice({ text: 'I picked up an incoming payment alert for GHS 250.00 from Efua Sarpong. What was this for?', direction: 'in', amount: '250.00', party: 'Efua Sarpong', asks: 'no-reason-in', choices: IN }),
  'notice-reason-pizza': () => notice({ text: 'Logged GHS 95.00 to Pizza Inn. What was it for?', source: 'ecobank', amount: '95.00', party: 'Pizza Inn', asks: 'no-reason-pizza', choices: OUT }),
  'notice-reason': () => notice({ text: 'I picked up an outgoing payment alert for GHS 120.00 to Kwame Boateng. What was this for?', amount: '120.00', party: 'Kwame Boateng', asks: 'no-reason-out', choices: OUT }),
};

const BETWEEN = 'Between my accounts';
/** What the server files a payment under until someone says what it was for. */
const UNSAID = { in: 'Money in', out: 'Money out' };

/** Gives a card that asks its receipt, from the payment the server already logged for it. */
function withReceipt(world, thread, { asks, ...message }) {
  if (!asks) return message;
  const { direction, amount, party } = message.notice;
  const taken = (id) => thread.some(({ receipts }) => receipts?.some((receipt) => receipt.transactionId === id));
  let entry = world.payments.find((item) => item.id === idOf(asks) && !item.removed && !taken(item.id));
  if (!entry) {
    entry = row(taken(idOf(asks)) ? randomUUID() : asks, { type: direction === 'in' ? 'income' : 'expense', date: TODAY, description: party, category: UNSAID[direction], paymentMethod: 'MTN MoMo', minor: Math.round(Number(amount) * 100), uncategorized: true });
    world.payments.unshift(entry);
  }
  return {
    ...message,
    text: message.text.replace(amount, entry.amount).replace(party, entry.description),
    ledgerChanged: true,
    notice: { ...message.notice, amount: entry.amount, party: entry.description },
    receipts: [{ transactionId: entry.id, item: entry.description, amount: entry.amount, currency: entry.currency, category: UNSAID[direction], date: entry.date }],
  };
}

const MINUTE = 60_000;

/** The conversation a scenario opens with, oldest first: [minutes ago, who, message]. */
function opening(scenario) {
  const all = { ...KINDS, ...NOTICES };
  if (scenario === 'empty') return [];
  if (scenario === 'first-day') {
    return [
      [40, 'assistant', { text: 'Hi Ama. Tell me what you spend and I’ll keep track.' }],
      [32, 'user', { text: 'Lunch at Chop Bar 45, Bolt to Osu 32' }],
      [31.9, 'assistant', { text: 'Saved. That’s GHS 77.00 today.', receipts: [saved('Lunch at Chop Bar', '45.00', 'Food'), saved('Bolt to Osu', '32.00', 'Transport')], ledgerChanged: true }],
    ];
  }
  const names = Object.keys(KINDS).filter((name) => name !== 'choices');
  const older = names.flatMap((name, index) => [
    ...(index % 3 === 0 ? [[26 * 60 + (names.length - index) * 10, 'user', { text: `Show me: ${name}` }]] : []),
    [26 * 60 + (names.length - index) * 10 - 0.1, 'assistant', all[name]()],
  ]);
  const cards = Object.keys(NOTICES);
  return [...older, ...cards.map((name, index) => [(cards.length - index) * 12, 'assistant', all[name]()])];
}

export function createThread(scenario, world) {
  const thread = [];
  let choices = [];
  let readId = null;
  let started = scenario !== 'empty';
  const failedOnce = new Set();

  function add(role, over, createdAt = new Date(now()).toISOString()) {
    const { choices: offered = [], ...message } = withReceipt(world, thread, over);
    const row = { id: randomUUID(), role, channel: 'web', clientId: null, chart: null, createdAt, ...message, ...(message.notice && offered.length ? { choices: offered } : {}) };
    thread.push(row);
    if (role === 'assistant') choices = offered;
    return row;
  }
  for (const [minutes, role, message] of opening(scenario)) {
    const createdAt = new Date(START - minutes * MINUTE).toISOString();
    add(role, message.notice ? { ...message, notice: { ...message.notice, at: createdAt } } : message, createdAt);
  }
  readId = thread.findLast((message) => message.role === 'assistant')?.id ?? null;

  return {
    add,
    messages: () => thread.slice(-80),
    choices: () => choices,
    find: (test) => thread.find(test),
    read(messageId) {
      readId = messageId ?? readId ?? thread.at(-1)?.id ?? null;
      started = true;
    },
    unread(ownerId) {
      const from = thread.findIndex((message) => message.id === readId);
      return { ok: true, ownerId, initialized: started, unreadCount: started ? thread.slice(from + 1).filter((message) => message.role === 'assistant').length : 0, latestMessageId: thread.findLast((message) => message.role === 'assistant')?.id ?? null };
    },
    removeReceipt(transactionId) {
      const line = thread.find((message) => message.receipts?.some((receipt) => receipt.transactionId === transactionId));
      if (!line || line.receiptsGone) return false;
      line.gone = [...(line.gone ?? []), transactionId];
      line.receiptsGone = line.receipts.every((receipt) => line.gone.includes(receipt.transactionId));
      if (line.receiptsGone && line.paymentNotice) line.canPutBack = true;
      return true;
    },
    closeOffer(category) {
      for (const { budgetOffer } of thread) if (budgetOffer?.category === category) budgetOffer.open = false;
    },
    card: (bankMessageId) => thread.find((message) => message.paymentNotice?.bankMessageId === bankMessageId),
    answered(card) {
      delete card.choices;
      if (card === thread.at(-1)) choices = [];
    },
    failsNow: (body) => body.text?.toLowerCase().includes('fail') && !failedOnce.has(body.clientId) && failedOnce.add(body.clientId),
    turn(body, said) {
      const { clientId } = body;
      const mine = () => thread.filter((message) => message.clientId === clientId);
      if (mine().some((message) => message.role === 'assistant')) return { ok: true, messages: mine(), choices };
      if (said) add('user', { text: said, clientId });
      const answer = add('assistant', { ...reply(thread, body), clientId });
      return { ok: true, actionId: answer.actionId ?? null, messages: mine(), choices, ledgerChanged: answer.ledgerChanged ?? false };
    },
  };
}

function reply(thread, { text = '', decision, actionId, choice, photoSize }) {
  if (decision) {
    const card = thread.find((message) => message.actionId === actionId);
    if (card) delete card.actionId;
    const lines = [...(card?.text ?? '').matchAll(/(?:Spent|Money in): GHS ([\d,.]+)[^·\n]* · (.+)/g)].map(([, amount, rest]) => {
      const [category, description] = rest.split(' · ').slice(0, -1);
      return saved(description ?? category, amount.replace(/,/g, ''), category);
    });
    return decision === 'confirm' ? { text: 'Saved.', receipts: lines, ledgerChanged: true } : { text: 'Okay, I won’t save it.', ledgerChanged: false };
  }
  if (photoSize) return { text: `Read your photo, ${photoSize} KB.`, receipts: [saved('Groceries at Makola', '86.00', 'Food')], ledgerChanged: true };
  if (choice) return { text: 'Got it.', receipts: [saved('Airtime', '20.00', 'Utilities')], ledgerChanged: true };
  const all = { ...NOTICES, ...KINDS };
  const name = Object.keys(all).find((kind) => text.toLowerCase().includes(kind));
  if (name) return all[name]();
  return /\d/.test(text) ? KINDS.confirm() : { text: `I can show you: ${Object.keys(all).join(', ')}.` };
}

export const seed = (scenario, world) => createThread(scenario, world);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const STEP_MS = Number(process.env.MOCK_STEP_MS ?? 700);

async function chat({ world, body, response }) {
  if (world.chat.failsNow(body)) {
    await wait(STEP_MS);
    return [500, { ok: false, text: 'Alfred could not complete that request.' }];
  }
  const said = body.text ?? world.chat.choices().flat().find((item) => item.choice === body.choice)?.label;
  response.writeHead(200, { 'content-type': 'application/x-ndjson' });
  for (const text of ['Reading your message', 'Checking your books']) {
    response.write(`${JSON.stringify({ type: 'step', text })}\n`);
    await wait(STEP_MS);
  }
  response.end(`${JSON.stringify({ type: 'result', status: 200, body: { ...world.chat.turn(body, said), settledActionId: body.actionId } })}\n`);
}

const answered = (world, text) => {
  world.chat.add('assistant', { text });
  return { ok: true };
};

const noCard = [404, { ok: false, text: 'That payment isn’t there any more.' }];

/** Files a payment from its card, as Money out or Money in becoming Food or Gift, or a move between accounts. */
function file(world, card, choice) {
  const { notice, receipts = [] } = card;
  const entry = world.payments.find((item) => item.id === receipts[0]?.transactionId);
  const between = choice === BETWEEN;
  card.paymentNotice.requiresPurpose = false;
  delete notice.pending;
  world.chat.answered(card);
  if (between) {
    delete card.receipts;
    delete card.always;
    notice.between = true;
    if (entry) Object.assign(entry, { type: 'transfer', category: 'Transfer', from: entry.paymentMethod, to: entry.description });
  } else {
    delete notice.between;
    delete card.moved;
    const kept = receipts[0] ?? { ...saved(notice.party ?? 'Payment', notice.amount, choice), currency: notice.currency };
    card.receipts = [{ ...kept, category: choice }];
    card.always = { payee: notice.party ?? kept.item, on: card.always?.on ?? false };
    if (entry) entry.category = choice;
  }
  if (entry) delete entry.uncategorized;
  const party = notice.party ? ` ${notice.direction === 'in' ? 'from' : 'to'} ${notice.party}` : '';
  const amount = `${notice.currency} ${notice.amount}`;
  card.text = between
    ? `${amount}${party} · Transfer between your accounts.`
    : `I picked up an ${notice.direction === 'in' ? 'incoming' : 'outgoing'} payment alert for ${amount}${party}. It is filed under ${choice}.`;
  return { ok: true, text: between ? 'Moved between your accounts.' : `Filed under ${choice}.` };
}

/** The phone's own action sends texts here. A payment is logged at once and its card asks what it was for. */
function text({ world, body, request }) {
  world.logging = { ...world.logging, status: 'on', problem: null };
  if (request.headers['x-alfred-link']) return { ok: true, outcome: 'linked' };
  if (request.headers['x-alfred-skipped']) return { ok: true, outcome: 'skipped' };
  const [, amount, name] = /GHS\s*([\d.]+) to ([A-Z ]+?)(?: Current|\.|$)/.exec(body.text ?? '') ?? [];
  if (!amount) return [422, { ok: false, error: 'dropped' }];
  const party = name.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  world.logging.lastText = new Date(now()).toISOString();
  world.chat.add('assistant', notice({ text: `Logged GHS ${amount} to ${party}. What was it for?`, amount, party, asks: `text ${randomUUID()}`, choices: OUT }));
  return { ok: true, outcome: 'logged' };
}

export const routes = {
  'POST /api/ingest/sms': text,
  'POST /api/bank/reason': (given) => {
    const { world, body } = given;
    if (!body.bankMessageId) return logging['POST /api/bank/reason'](given);
    const card = world.chat.card(body.bankMessageId);
    return card && !card.receiptsGone ? file(world, card, body.choice) : noCard;
  },
  'POST /api/bank/reason/always': ({ world, body }) => {
    const card = world.chat.card(body.bankMessageId);
    if (!card?.always) return noCard;
    card.always.on = body.on;
    return { ok: true };
  },
  'POST /api/bank/reason/restore': ({ world, body }) => {
    const card = world.chat.card(body.bankMessageId);
    if (!card?.canPutBack) return noCard;
    for (const { transactionId } of card.receipts) for (const item of world.payments) if (item.id === transactionId) delete item.removed;
    for (const name of ['receiptsGone', 'canPutBack', 'gone']) delete card[name];
    return { ok: true };
  },
  /** Makes a message arrive by itself. There's no live connection, so the app sees it on its next read. */
  'POST /push': ({ world, url }) => {
    const all = { ...KINDS, ...NOTICES };
    const kind = all[url.searchParams.get('kind') ?? 'words'];
    return kind ? { ok: true, id: world.chat.add('assistant', kind()).id } : [400, { ok: false, text: `Kinds: ${Object.keys(all).join(', ')}` }];
  },
  'GET /api/chat': ({ world, url }) =>
    url.searchParams.get('part') === 'choices'
      ? { ok: true, messages: [], choices: world.chat.choices(), choicesUnavailable: false }
      : { ok: true, ownerId: world.ownerId, messages: world.chat.messages(), choicesNeeded: world.chat.choices().length > 0 },
  'POST /api/chat': chat,
  'POST /api/chat/image': async ({ world, raw }) => {
    const form = raw.toString('latin1');
    const clientId = /name="clientId"\r\n\r\n([\w-]+)/.exec(form)?.[1];
    if (!clientId || !/name="image"[^\r]*\r\ncontent-type: image\/jpeg/i.test(form)) return [400, { ok: false, text: "Alfred couldn't read that image." }];
    await wait(STEP_MS * 2);
    return world.chat.turn({ clientId, photoSize: Math.ceil(form.length / 1024) }, '📷 Screenshot');
  },
  'GET /api/chat/notifications': ({ world }) => world.chat.unread(world.ownerId),
  'POST /api/chat/notifications': ({ world, body, request }) => {
    if (request.headers['x-alfred-owner'] !== world.ownerId) return [409, { ok: false }];
    if (body.op === 'initialize' || body.messageId) world.chat.read(body.messageId);
    return world.chat.unread(world.ownerId);
  },
  'POST /api/chat/announcement': ({ world, body }) => {
    const note = world.chat.find((message) => message.id === body.messageId)?.teamAnnouncement;
    if (!note) return [404, { ok: false }];
    note.gotIt = true;
    return answered(world, 'Glad you’re up to date. Anything to log?');
  },
  'POST /api/checkins': ({ world, body }) => {
    if (body.answer !== 'nothing') return answered(world, { keep: 'I’ll check in again this evening.', skip: 'No more check-ins today.', fresh: 'A clean page from Monday.' }[body.answer] ?? 'Okay.');
    checkInToday(world);
    return { ok: true };
  },
};
