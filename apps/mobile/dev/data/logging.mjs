import { at, isNew } from './clock.mjs';

/** Automated logging from bank texts: on for `full`, broken for `problem`, off for new people. */
export function seed(scenario) {
  if (isNew(scenario)) return { status: 'not_set_up' };
  return scenario === 'problem' ? { status: 'on', lastText: at(3, '09:12'), problem: 'old_key' } : { status: 'on', lastText: at(0, '16:05'), problem: null };
}

function automation(world) {
  const { logging } = world;
  const last = logging.status === 'on' ? world.payments.find((row) => row.type !== 'transfer' && row.paymentMethod && (row.uncategorized || !row.receipt)) : null;
  return {
    ok: true,
    ownerId: world.ownerId,
    logging,
    lastPayment: last ? { id: last.id, description: last.description, category: last.category, paymentMethod: last.paymentMethod, type: last.type, amount: last.amount, currency: last.currency, loggedAt: logging.lastText } : null,
    banner: logging.status !== 'on' && !world.bannerHidden,
  };
}

const HEALTH = { not_set_up: 'not_set_up', not_linked: 'not_linked', on: 'working' };

export function token({ status, lastText = null, problem = null }) {
  const failed = at(0, '18:35');
  const rejected = problem === 'old_key' ? { at: failed, reason: 'old_key' } : null;
  const linked = status === 'on';
  return {
    ok: true,
    linked,
    rejected,
    signals: { hasKey: status !== 'not_set_up', lastUsedAt: linked ? lastText : null, lastEmptyAt: problem === 'no_text' ? failed : null, lastRejectedAt: rejected?.at ?? null, lastTextAt: lastText },
    health: problem ?? HEALTH[status],
  };
}

const link = (world) => {
  world.logging = { status: 'not_linked', lastText: null };
  const key = `alf_${'made-up-'.repeat(4)}`;
  return { ok: true, token: key, account: '0123456789abcdef', paste: JSON.stringify({ key, account: '0123456789abcdef' }), link: 'https://example.com/shortcut' };
};
const unlink = ({ world }) => {
  world.logging = { status: 'not_set_up' };
  return { ok: true, logging: world.logging };
};

export const routes = {
  'GET /api/bank/token': ({ world }) => token(world.logging),
  'POST /api/bank/token': ({ world }) => link(world),
  'DELETE /api/bank/token': unlink,
  'POST /api/bank/automation/unlink': unlink,
  'GET /api/bank/automation': ({ world }) => automation(world),
  'DELETE /api/bank/automation/banner': ({ world }) => {
    world.bannerHidden = true;
    return { ok: true };
  },
  'GET /api/bank/reason': ({ world, url }) => {
    const found = world.payments.find((row) => row.id === url.searchParams.get('transactionId'));
    if (!found?.receipt) return { ok: true, reason: null };
    return { ok: true, reason: { direction: found.type === 'income' ? 'in' : 'out', current: found.uncategorized ? null : found.category } };
  },
  'POST /api/bank/reason': ({ world, body }) => {
    const found = world.payments.find((row) => row.id === body.transactionId);
    if (!found) return [409, { ok: false, text: 'Only a payment logged from a text can be changed here.' }];
    if (body.choice) found.category = body.choice;
    delete found.uncategorized;
    return { ok: true, text: 'Changed.' };
  },
  'POST /api/bank/label': () => ({ ok: true, text: 'Saved.' }),
  'POST /api/bank/review': () => ({ ok: true, text: 'Sorted 1 payment.', sorted: 1 }),
};
