import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';

import { SCENARIOS } from '../data/clock.mjs';

/** Stands in for Supabase sign-in. Any password or code works; `wrong` and `000000` don't. */
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const YEARS = 10 * 365 * 86_400;

/** `ama.mensah+empty@example.com` signs in to the `empty` scenario; no plus means `full`. */
export const scenarioOf = (email = '') => SCENARIOS.find((name) => email.includes(`+${name}@`)) ?? 'full';

export function claims(authorization) {
  try {
    const { sub, session_id: visit, scenario } = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString());
    return SCENARIOS.includes(scenario) ? { ownerId: sub, visit, scenario } : null;
  } catch {
    return null;
  }
}

const user = (ownerId, email) => ({ id: ownerId, aud: 'authenticated', role: 'authenticated', email, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [], created_at: '2026-06-01T09:00:00Z' });

function session({ ownerId, visit, scenario }, nowMs) {
  const seconds = Math.floor(nowMs / 1000);
  const payload = { sub: ownerId, aud: 'authenticated', role: 'authenticated', session_id: visit, scenario, email: 'ama.mensah@example.com', iat: seconds, exp: seconds + YEARS };
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.${encode('made-up')}`,
    token_type: 'bearer', expires_in: YEARS, expires_at: seconds + YEARS,
    refresh_token: encode({ ownerId, visit, scenario }), user: user(ownerId, payload.email),
  };
}

const refused = (code, message) => [400, { code: 400, error_code: code, msg: message }];

/** Each sign-in is a fresh copy of its scenario, so one agent's taps never show in another's picture. */
const newVisit = (email) => ({ ownerId: '11111111-1111-4111-8111-111111111111', visit: randomUUID(), scenario: scenarioOf(email) });

export const authRoutes = {
  'POST /auth/v1/token': ({ url, body, now }) => {
    if (url.searchParams.get('grant_type') === 'refresh_token') {
      try {
        return session(JSON.parse(Buffer.from(body.refresh_token, 'base64url').toString()), now());
      } catch {
        return refused('refresh_token_not_found', 'Invalid Refresh Token');
      }
    }
    return body.password === 'wrong' ? refused('invalid_credentials', 'Invalid login credentials') : session(newVisit(body.email), now());
  },
  'POST /auth/v1/verify': ({ body, now }) => (body.token === '000000' ? [403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' }] : session(newVisit(body.email), now())),
  'POST /auth/v1/otp': () => ({}),
  'POST /auth/v1/signup': ({ body, now }) => session(newVisit(body.email), now()),
  'POST /auth/v1/recover': () => ({}),
  'GET /auth/v1/user': ({ who }) => (who ? user(who.ownerId, 'ama.mensah@example.com') : [401, { code: 401, msg: 'Not signed in' }]),
  'PUT /auth/v1/user': ({ who }) => (who ? user(who.ownerId, 'ama.mensah@example.com') : [401, { code: 401, msg: 'Not signed in' }]),
  'POST /auth/v1/logout': () => [204, null],
};
