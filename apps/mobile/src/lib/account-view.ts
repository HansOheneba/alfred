import { cleanEmail, emailOk, passwordProblem } from './auth-view';

export type AccountPage = 'account' | 'email' | 'password';

export const newEmailReady = (typed: string, current: string) => emailOk(typed) && cleanEmail(typed) !== current.trim().toLowerCase();

export type PasswordNotes = { length: 'none' | 'good' | 'short' | 'long'; again: 'none' | 'different' };

/** What each password box says. Nothing turns red before the first try at saving. */
export function passwordNotes(password: string, again: string, tried: boolean): PasswordNotes {
  const problem = passwordProblem(password);
  const wrong = problem === 'long-password' ? 'long' : 'short';
  return {
    length: problem === null ? 'good' : tried || wrong === 'long' ? wrong : 'none',
    again: tried && problem === null && password !== again ? 'different' : 'none',
  };
}

export const passwordReady = (password: string, again: string) => passwordProblem(password) === null && password === again;

export const exportName = (now: Date) => `alfred-data-${now.toISOString().slice(0, 10)}.zip`;

export type Leaving = 'sign-out' | 'delete-data' | 'close-account';

export const LEAVING: Record<Leaving, { title: string; text: string; confirm: string }> = {
  'sign-out': { title: 'Sign out of Alfred?', text: 'Your payments stay in Alfred. Sign back in with your email.', confirm: 'Sign out' },
  'delete-data': {
    title: 'Delete all your data?',
    text: 'Every payment, budget and chat with Alfred goes for good, and you start fresh. Your account and settings stay.',
    confirm: 'Delete everything',
  },
  'close-account': {
    title: 'Close your account?',
    text: 'Your account and everything in it go for good: every payment, budget and chat, your settings and any feedback you sent. You can’t undo this.',
    confirm: 'Close my account',
  },
};

export const FEEDBACK_KINDS = [
  { value: 'broke', label: 'Something broke' },
  { value: 'confusing', label: 'Confusing' },
  { value: 'idea', label: 'An idea' },
] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]['value'];
export const MAX_SHOTS = 3;
export const MAX_FEEDBACK_CHARS = 4000;
