export const CODE_LENGTH = 6;
/** The same list as lib/auth/password-rules.ts on the server, which has the final say. */
export const PASSWORD_RULES: readonly { text: string; met: (password: string) => boolean }[] = [
  { text: 'At least 8 characters', met: (password) => password.length >= 8 },
  { text: 'An uppercase letter', met: (password) => /[A-Z]/.test(password) },
  { text: 'A lowercase letter', met: (password) => /[a-z]/.test(password) },
  { text: 'A number', met: (password) => /[0-9]/.test(password) },
  { text: 'A symbol, like ! or -', met: (password) => /[^A-Za-z0-9\s]/.test(password) },
];
export const RESEND_WAIT_MS = 30_000;

export type Provider = 'google' | 'apple';
/** Empty until Supabase allows alfred://sign-in as a return address. Apple refuses an app that offers Google alone. */
export const PROVIDERS: readonly Provider[] = [];

export type Entry = 'create' | 'return' | 'password' | 'forgot';
export type CodeFor = Exclude<Entry, 'password'>;
export type Step =
  | { at: Entry }
  | { at: 'code'; for: CodeFor; round: number; resend: 'ready' | 'waiting' }
  | { at: 'new-password' };
export type Sending = 'code' | 'resend' | 'sign-in' | 'save' | 'finish' | Provider;
export type Problem =
  | 'offline' | 'closed' | 'bad-email' | 'wrong-code' | 'no-password' | 'wrong-password' | 'weak-password' | 'long-password'
  | 'too-many' | 'too-slow' | 'not-sent' | 'not-signed-in' | 'not-saved' | 'cannot-save' | 'provider';

export type Flow = { step: Step; email: string; sending: Sending | null; problem: Problem | null };
export type FlowEvent =
  | { type: 'go'; to: Entry }
  | { type: 'back' }
  | { type: 'email'; email: string }
  | { type: 'edited' }
  | { type: 'send'; sending: Sending }
  | { type: 'stopped'; problem: Problem | null }
  | { type: 'code-sent' }
  | { type: 'resend-ready' }
  | { type: 'code-accepted' };

export const START: Flow = { step: { at: 'return' }, email: '', sending: null, problem: null };

const PRESSES = new Set<FlowEvent['type']>(['go', 'back', 'email', 'edited']);

export function nextFlow(flow: Flow, event: FlowEvent): Flow {
  if (flow.sending && PRESSES.has(event.type)) return flow;
  const { step } = flow;
  const settled = { ...flow, sending: null, problem: null };
  switch (event.type) {
    case 'go':
      return { ...settled, step: { at: event.to } };
    case 'back':
      if (step.at === 'code') return { ...settled, step: { at: step.for } };
      return step.at === 'forgot' ? { ...settled, step: { at: 'password' } } : flow;
    case 'email':
      return { ...settled, email: event.email };
    case 'edited':
      return flow.problem ? settled : flow;
    case 'send':
      return { ...flow, sending: event.sending, problem: null };
    case 'stopped':
      return { ...settled, problem: event.problem, step: event.problem === 'too-slow' ? { at: 'forgot' } : step };
    case 'code-sent':
      if (step.at === 'code') return { ...settled, step: { ...step, round: step.round + 1, resend: 'waiting' } };
      if (step.at === 'password' || step.at === 'new-password') return flow;
      return { ...settled, step: { at: 'code', for: step.at, round: 1, resend: 'ready' } };
    case 'resend-ready':
      return step.at === 'code' ? { ...flow, step: { ...step, resend: 'ready' } } : flow;
    case 'code-accepted':
      return { ...settled, step: { at: 'new-password' } };
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const cleanEmail = (typed: string) => typed.trim().toLowerCase();
export const emailOk = (typed: string) => EMAIL.test(cleanEmail(typed));

/** What the boxes hold after typing or pasting. A digit typed after a refused code starts a new one. */
export function nextCode(current: string, typed: string, refused: boolean): string {
  const alone = /(?<!\d)\d{6}(?!\d)/.exec(typed);
  if (alone) return alone[0];
  const digits = typed.replace(/\D/g, '');
  if (digits.length <= CODE_LENGTH) return digits;
  if (digits.length === current.length + 1) return refused ? digits.slice(-1) : current;
  return digits.slice(-CODE_LENGTH);
}

export function passwordProblem(password: string): 'weak-password' | 'long-password' | null {
  if (new TextEncoder().encode(password).length > 72) return 'long-password';
  return PASSWORD_RULES.every((rule) => rule.met(password)) ? null : 'weak-password';
}

/** Never says whether the email has an account: the server's own words stay out of the app. */
export function codeProblem(mode: 'sign-in' | 'sign-up', status: number, body: { ok?: unknown }): Problem | null {
  if (status === 200 && body.ok === true) return null;
  if (status === 429) return 'too-many';
  return mode === 'sign-up' && status === 403 ? 'closed' : 'not-sent';
}

/** `error` is what Supabase gives back. A status of 0 means the phone never reached it. */
export function signInProblem(error: { status?: number } | null, wrong: 'wrong-code' | 'wrong-password'): Problem | null {
  if (!error) return null;
  if (error.status === 0) return 'offline';
  if (error.status === 429) return 'too-many';
  return error.status && error.status >= 400 && error.status < 500 ? wrong : 'not-signed-in';
}

export function saveProblem(status: number, body: { ok?: unknown; step?: unknown }): Problem | null {
  if (status === 200 && body.ok === true) return body.step === 'code' ? 'too-slow' : null;
  if (status === 429) return 'too-many';
  return status === 401 || status === 403 || status === 404 ? 'cannot-save' : 'not-saved';
}

export function sessionIn(url: string): { access_token: string; refresh_token: string } | null {
  const parts = new URLSearchParams(url.split('#')[1] ?? '');
  const access_token = parts.get('access_token');
  const refresh_token = parts.get('refresh_token');
  return access_token && refresh_token ? { access_token, refresh_token } : null;
}

export type Words = { kind: 'line'; text: string } | { kind: 'card'; icon: 'wifi.slash' | 'envelope' | 'key'; title: string; text: string };

const line = (text: string): Words => ({ kind: 'line', text });

const WORDS: Record<Problem, Words> = {
  offline: { kind: 'card', icon: 'wifi.slash', title: 'You look offline', text: 'Check your connection and try again.' },
  closed: { kind: 'card', icon: 'envelope', title: 'Alfred is invite-only for now', text: 'Ask the person who invited you to add this email.' },
  'cannot-save': { kind: 'card', icon: 'key', title: 'You’re signed in', text: 'Alfred can’t change a password in the app yet. You can do it on the web, in Settings.' },
  'bad-email': line('Enter your email address.'),
  'wrong-code': line('That code isn’t right, or it’s too old.'),
  'no-password': line('Enter your password.'),
  'wrong-password': line('That email or password isn’t right.'),
  'weak-password': line('Your password needs everything below.'),
  'long-password': line('Use at most 72 characters.'),
  'too-many': line('Wait a few minutes, then try again.'),
  'too-slow': line('That took a while. Send yourself a new code.'),
  'not-sent': line('Alfred couldn’t send that code. Try again.'),
  'not-signed-in': line('Alfred couldn’t sign you in. Try again.'),
  'not-saved': line('Alfred couldn’t save that. Try again.'),
  provider: line('That didn’t work. Try again, or use your email.'),
};

export const wordsFor = (problem: Problem): Words => WORDS[problem];
