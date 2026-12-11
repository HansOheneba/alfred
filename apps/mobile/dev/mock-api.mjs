/**
 * A stand-in for Alfred's API with made-up data, so the app's chat can be tried without a model, a database or a cost:
 *
 *   node dev/mock-api.mjs            (add --empty for a first conversation)
 *   EXPO_PUBLIC_API_URL=http://localhost:3011 npx expo start
 *
 * Say the name of a kind below ("donut", "confirm", "saved"…) and Alfred answers with it; "fail" fails once, then
 * works on Retry. To make a message arrive by itself: curl -X POST 'localhost:3011/push?kind=weekly'. There's no live
 * connection here, so the app sees that one on its next read: leave the app and come back.
 * Signing in still goes to Supabase; only its user id is read from the token, and nothing checks it.
 */
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = 3011;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const dateOf = (back = 0) => new Date(Date.now() - back * DAY).toISOString().slice(0, 10);
const spoken = (back = 0) => new Date(Date.now() - back * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const period = dateOf().slice(0, 7);

const saved = (item, amount, category) => ({ transactionId: randomUUID(), item, amount, currency: 'GHS', category, date: dateOf() });
const spending = [['Groceries', 64000, 9], ['Transport', 31500, 14], ['Eating out', 28050, 11], ['Utilities', 18000, 2], ['Data', 9900, 4], ['Gifts', 5000, 1], ['Other', 2500, 2]];
const drawn = (style, by, over = {}) => ({
  kind: 'chart', title: 'Where it went', subtitle: 'This month', style, by, measure: 'spending', currency: 'GHS', totalMinor: spending.reduce((sum, [, minor]) => sum + minor, 0),
  rows: spending.slice(0, 5).map(([label, minor, count]) => ({ label, minor, count, ask: `Show my ${label} payments this month` })), ...over,
});
const days = (extra) => Array.from({ length: 14 }, (_, index) => {
  const minor = [4500, 0, 12000, 7300, 2500, 18900, 6100, 0, 9400, 3000, 22000, 5200, 8800, 4100][index];
  return { label: spoken(13 - index).split(' ').slice(0, 2).join(' '), minor, count: minor ? 2 : 0, ask: `What did I spend on ${spoken(13 - index)}?`, ...extra?.(index) };
});

/** Every kind of message the app can draw. `choices` are the answer buttons that come with it. */
const KINDS = {
  words: () => ({ text: 'Nothing spent yet today.' }),
  list: () => ({ text: 'Here’s today so far:\n• Lunch at Auntie Muni, GHS 45.00\n• Okada to Osu, GHS 12.00\n• Airtime, GHS 20.00\nAnything else?' }),
  telegram: () => ({ text: 'Good evening. Did you spend anything today?', channel: 'telegram' }),
  confirm: () => ({ text: `Save this?\nSpent: GHS 45.00 · Eating out · Lunch at Auntie Muni · ${spoken()}`, actionId: randomUUID() }),
  category: () => {
    const actionId = randomUUID();
    return { text: `Bolt → Transport?\nSpent: GHS 32.00 · Transport · Bolt · ${spoken(1)}`, actionId, choices: [[{ label: 'Another category', choice: `m:${actionId}:c` }]] };
  },
  question: () => ({ text: 'Before I log okada, the lunch card is still open. Save it or drop it?', actionId: randomUUID() }),
  expired: () => ({ text: `Save this?\nSpent: GHS 18.00 · Data · MTN bundle · ${spoken(2)}`, cardExpired: true }),
  saved: () => ({ text: 'Saved. That’s GHS 57.00 today.', receipts: [saved('Lunch at Auntie Muni', '45.00', 'Eating out'), saved('Okada to Osu', '12.00', 'Transport')], ledgerChanged: true }),
  budget: () => ({ text: 'Your Groceries budget is GHS 800.00 a month.', receipts: [{ ...saved('Groceries budget, GHS 800.00 a month', '800.00', 'Groceries'), budget: { period, previous: '600.00' } }], ledgerChanged: true }),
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

const thread = [];
let choices = [];
let readId = null;
let started = false;
const failedOnce = new Set();

function add(role, over, createdAt = new Date().toISOString()) {
  const { choices: offered = [], ...message } = over;
  const row = { id: randomUUID(), role, channel: 'web', clientId: null, chart: null, createdAt, ...message };
  thread.push(row);
  if (role === 'assistant') choices = offered;
  return row;
}

if (!process.argv.includes('--empty')) {
  const names = Object.keys(KINDS).filter((name) => name !== 'choices');
  names.forEach((name, index) => {
    const at = new Date(Date.now() - DAY - (names.length - index) * 10 * MINUTE).toISOString();
    if (index % 3 === 0) add('user', { text: `Show me: ${name}` }, at);
    add('assistant', KINDS[name](), new Date(Date.parse(at) + 1000).toISOString());
  });
  add('assistant', KINDS.choices(), new Date(Date.now() - DAY).toISOString());
}

/** What Alfred says back. A decision settles its card; anything else is looked up by name. */
function reply({ text = '', decision, actionId, choice, photoSize }) {
  if (decision) {
    const card = thread.find((message) => message.actionId === actionId);
    if (card) delete card.actionId;
    return decision === 'confirm' ? KINDS.saved() : { text: 'Okay, I won’t save it.', ledgerChanged: false };
  }
  if (photoSize) return { text: `Read your photo, ${photoSize} KB.`, receipts: [saved('Groceries at Makola', '86.00', 'Groceries')], ledgerChanged: true };
  if (choice) return { text: 'Got it.', receipts: [saved('Airtime', '20.00', 'Data')], ledgerChanged: true };
  const name = Object.keys(KINDS).find((kind) => text.toLowerCase().includes(kind));
  if (name) return KINDS[name]();
  return /\d/.test(text) ? KINDS.confirm() : { text: `I can show you: ${Object.keys(KINDS).join(', ')}.` };
}

function turn(body, said) {
  const { clientId } = body;
  const before = thread.filter((message) => message.clientId === clientId);
  if (before.some((message) => message.role === 'assistant')) return { ok: true, messages: before, choices };
  if (said) add('user', { text: said, clientId });
  const answer = add('assistant', { ...reply(body), clientId });
  return { ok: true, actionId: answer.actionId ?? null, messages: thread.filter((message) => message.clientId === clientId), choices, ledgerChanged: answer.ledgerChanged ?? false };
}

const send = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function bodyOf(request) {
  const parts = [];
  for await (const part of request) parts.push(part);
  return Buffer.concat(parts);
}

function ownerOf(request) {
  try {
    return JSON.parse(Buffer.from(request.headers.authorization.split('.')[1], 'base64url').toString()).sub;
  } catch {
    return 'mock-owner';
  }
}

const unread = (ownerId) => {
  const from = thread.findIndex((message) => message.id === readId);
  return { ok: true, ownerId, initialized: started, unreadCount: started ? thread.slice(from + 1).filter((message) => message.role === 'assistant').length : 0, latestMessageId: thread.findLast((message) => message.role === 'assistant')?.id ?? null };
};

async function chat(request, response) {
  const body = JSON.parse(await bodyOf(request));
  if (body.text?.toLowerCase().includes('fail') && !failedOnce.has(body.clientId)) {
    failedOnce.add(body.clientId);
    await wait(600);
    return send(response, 500, { ok: false, text: 'Alfred could not complete that request.' });
  }
  const said = body.text ?? choices.flat().find((item) => item.choice === body.choice)?.label;
  response.writeHead(200, { 'content-type': 'application/x-ndjson' });
  for (const text of ['Reading your message', 'Checking your books']) {
    response.write(`${JSON.stringify({ type: 'step', text })}\n`);
    await wait(700);
  }
  response.end(`${JSON.stringify({ type: 'result', status: 200, body: { ...turn(body, said), settledActionId: body.actionId } })}\n`);
}

/** Alfred's answer to something tapped rather than said. */
const answered = (response, text) => {
  add('assistant', { text });
  send(response, 200, { ok: true });
};

const budgetSaved = async (_, response) => {
  for (const { budgetOffer } of thread) if (budgetOffer) budgetOffer.open = false;
  send(response, 200, { ok: true });
};

const ROUTES = {
  'POST /push': (_, response, url) => {
    const kind = KINDS[url.searchParams.get('kind') ?? 'words'];
    if (!kind) return send(response, 400, { ok: false, text: `Kinds: ${Object.keys(KINDS).join(', ')}` });
    send(response, 200, { ok: true, id: add('assistant', kind()).id });
  },
  'GET /api/chat': (request, response, url) =>
    url.searchParams.get('part') === 'choices'
      ? send(response, 200, { ok: true, messages: [], choices, choicesUnavailable: false })
      : send(response, 200, { ok: true, ownerId: ownerOf(request), messages: thread.slice(-80), choicesNeeded: choices.length > 0 }),
  'POST /api/chat': chat,
  'POST /api/chat/image': async (request, response) => {
    const form = (await bodyOf(request)).toString('latin1');
    const clientId = /name="clientId"\r\n\r\n([\w-]+)/.exec(form)?.[1];
    if (!clientId || !/name="image"[^\r]*\r\ncontent-type: image\/jpeg/i.test(form)) return send(response, 400, { ok: false, text: "Alfred couldn't read that image." });
    await wait(1500);
    send(response, 200, turn({ clientId, photoSize: Math.ceil(form.length / 1024) }, '📷 Screenshot'));
  },
  'GET /api/chat/notifications': (request, response) => send(response, 200, unread(ownerOf(request))),
  'POST /api/chat/notifications': async (request, response) => {
    if (request.headers['x-alfred-owner'] !== ownerOf(request)) return send(response, 409, { ok: false });
    const body = JSON.parse(await bodyOf(request));
    if (body.op === 'initialize' || body.messageId) readId = body.messageId ?? thread.at(-1)?.id ?? null;
    started = true;
    send(response, 200, unread(ownerOf(request)));
  },
  'POST /api/chat/announcement': async (request, response) => {
    const { messageId } = JSON.parse(await bodyOf(request));
    const note = thread.find((message) => message.id === messageId)?.teamAnnouncement;
    if (!note) return send(response, 404, { ok: false });
    note.gotIt = true;
    answered(response, 'Glad you’re up to date. Anything to log?');
  },
  'POST /api/checkins': async (request, response) => {
    const { answer } = JSON.parse(await bodyOf(request));
    answered(response, { keep: 'I’ll check in again this evening.', skip: 'No more check-ins today.', fresh: 'A clean page from Monday.' }[answer] ?? 'Okay.');
  },
  'DELETE /api/transactions': async (request, response) => {
    const { transactionId } = JSON.parse(await bodyOf(request));
    const line = thread.find((message) => message.receipts?.some((receipt) => receipt.transactionId === transactionId));
    if (!line || line.gone?.has(transactionId)) return send(response, 404, { ok: false, text: 'That payment isn’t there any more.' });
    Object.defineProperty(line, 'gone', { value: new Set([...(line.gone ?? []), transactionId]), enumerable: false, configurable: true });
    line.receiptsGone = line.receipts.every((receipt) => line.gone.has(receipt.transactionId));
    send(response, 200, { ok: true });
  },
  'POST /api/budgets': budgetSaved,
  'DELETE /api/budgets': budgetSaved,
  'PATCH /api/budgets/tracked': budgetSaved,
  'GET /api/settings': (_, response) => send(response, 200, {
    ok: true,
    settings: { name: 'Ama', email: 'ama@example.com', hasPassword: false, currency: 'GHS', timezone: 'Africa/Accra', checkins: { morning: { on: false, time: '08:00' }, commute: { on: false, time: '13:00' }, evening: { on: true, time: '20:00' } }, budgetAlerts: true, newsEmails: false, milestones: true },
  }),
  'GET /api/categories': (_, response) => send(response, 200, { ok: true, categories: [] }),
};

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const route = ROUTES[`${request.method} ${url.pathname}`];
  console.log(request.method, request.url);
  if (!route) return send(response, 404, { ok: false, text: 'The mock API only does chat and settings.' });
  try {
    await route(request, response, url);
  } catch (error) {
    console.error(error);
    if (!response.headersSent) send(response, 500, { ok: false, text: 'The mock API tripped over that.' });
  }
}).listen(PORT, 'localhost', () => console.log(`Mock Alfred on http://localhost:${PORT}`));
