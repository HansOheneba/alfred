/** Who is signed in. The email a picture signs in with says which scenario it gets; this is the one screens show. */
export const seed = (scenario) => ({
  name: scenario === 'empty' ? '' : 'Ama Mensah',
  email: 'ama.mensah@example.com',
  hasPassword: scenario !== 'first-day',
});

export const routes = {
  'POST /api/auth/otp': () => ({ ok: true }),
  'POST /api/account/password': ({ world }) => {
    world.account.hasPassword = true;
    return { ok: true };
  },
  'POST /api/account/email': () => ({ ok: true }),
  'DELETE /api/account': () => ({ ok: true }),
  'GET /api/onboarding': ({ world }) => ({ ok: true, onboarded: world.scenario !== 'empty', currency: 'GHS', nearbyCurrencies: ['GHS', 'XOF', 'NGN'], suggestedName: 'Ama' }),
  'POST /api/onboarding': () => ({ ok: true, tracked: [] }),
};
