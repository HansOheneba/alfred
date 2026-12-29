import { at, isNew } from './clock.mjs';

/** Automated logging from bank texts: on for `full`, broken for `problem`, off for new people. */
export function seed(scenario) {
  if (isNew(scenario)) return { status: 'not_set_up' };
  return scenario === 'problem' ? { status: 'on', lastText: at(3, '09:12'), problem: 'old_key' } : { status: 'on', lastText: at(0, '16:05'), problem: null };
}

const HEALTH = { not_set_up: 'not_set_up', not_linked: 'not_linked', on: 'working' };

export function token({ status, lastText = null, problem = null }) {
  const rejected = problem === 'old_key' ? { at: at(0, '10:30'), reason: 'old_key' } : null;
  const linked = status === 'on';
  return {
    ok: true,
    linked,
    rejected,
    signals: { hasKey: status !== 'not_set_up', lastUsedAt: linked ? lastText : null, lastEmptyAt: problem === 'no_text' ? at(0, '10:30') : null, lastRejectedAt: rejected?.at ?? null, lastTextAt: lastText },
    health: problem ?? HEALTH[status],
  };
}

const link = (world) => {
  world.logging = { status: 'not_linked', lastText: null };
  return { ok: true, token: 'made-up-key', paste: 'made-up-key', link: 'https://example.com/shortcut' };
};
const unlink = ({ world }) => {
  world.logging = { status: 'not_set_up' };
  return { ok: true };
};

export const routes = {
  'GET /api/bank/automation': ({ world }) => ({ ok: true, ownerId: world.ownerId, logging: world.logging, lastPayment: null, banner: world.scenario === 'banner' && !world.refused }),
  'DELETE /api/bank/automation/banner': ({ world }) => { world.refused = true; return { ok: true }; },
  'GET /api/bank/token': ({ world }) => token(world.logging),
  'POST /api/bank/token': ({ world }) => link(world),
  'DELETE /api/bank/token': unlink,
  'POST /api/bank/automation/unlink': unlink,
  'POST /api/bank/automation/banner': () => ({ ok: true }),
  'GET /api/bank/reason': () => ({ ok: true, reason: null }),
  'POST /api/bank/reason': () => ({ ok: true, text: 'Changed.' }),
  'POST /api/bank/label': () => ({ ok: true, text: 'Saved.' }),
  'POST /api/bank/review': () => ({ ok: true, text: 'Sorted 1 payment.', sorted: 1 }),
};
