const WRONG = [400, { ok: false, text: 'That code didn’t work. Check it or send a new one.' }];
const bad = (code) => code === '000000';

/** What Settings asks for that no other file answers. A new password ending in "later" asks for an emailed code first. */
export const routes = {
  'POST /api/account/email': ({ world, body }) => {
    if (body.email.startsWith('taken')) return [409, { ok: false, text: 'Another account uses that email.' }];
    if (!body.code) return { ok: true, step: 'current' };
    if (bad(body.code)) return WRONG;
    world.account.email = body.email;
    return { ok: true, step: 'new' };
  },
  'POST /api/account/password': ({ world, body }) => {
    if (!body.code && body.password.endsWith('later')) return { ok: true, step: 'code' };
    if (bad(body.code)) return WRONG;
    world.account.hasPassword = true;
    return { ok: true, step: 'saved' };
  },
  'DELETE /api/account/data': ({ world }) => (world.scenario === 'problem' ? [500, { ok: false, text: 'Not deleted.' }] : { ok: true }),
  'GET /api/account/export': () => [500, { ok: false, text: 'Your data couldn’t be prepared. Try again.' }],
  'GET /api/bank/automation': ({ world }) => ({ ok: true, ownerId: world.ownerId, logging: world.logging, lastPayment: null, banner: false }),
  'POST /api/notifications/phone': () => ({ ok: true }),
  'DELETE /api/notifications/phone': () => ({ ok: true }),
  'POST /api/feedback': ({ world }) => (world.scenario === 'problem' ? [429, { ok: false, text: 'That’s a lot of feedback at once. Try again in an hour.' }] : { ok: true, id: 'made-up' }),
};
