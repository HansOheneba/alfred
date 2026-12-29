import type { AutomationStatus } from '../../modules/log-with-alfred/state';

import { dayName, money, signed, typedMinor } from './money';

export type LoggedPayment = { id: string; description: string; category: string; type: 'income' | 'expense'; amount: string; currency: string; loggedAt: string; paymentMethod?: string | null };
export type Logging = { status: 'not_set_up' } | { status: 'on' | 'not_linked'; lastText: string | null; problem?: 'old_key' | 'no_text' | null };
export type ServerSide = { logging: Logging; lastPayment: LoggedPayment | null };

/** The currencies whose payment texts the filter in lib/bank/sms-filter.ts can read. */
const READABLE = new Set(['GHS']);
export const automationFits = (currency: string) => READABLE.has(currency);

export type Path = 'one_tap' | 'steps';

/** `before` is when the server logged the payment that was already last, so the two clocks never mix. */
type Begun = { currency: string; offered: Path; before: string | null };
type Trying = Begun & { via: Path; since: number };
export type Setup =
  | { step: 'intro' }
  /** `opened` once a new shortcut was started, so coming back never starts a second one. */
  | ({ step: Path; opened?: true } & Begun)
  | ({ step: 'try' | 'fix' } & Trying)
  | { step: 'done'; payment: LoggedPayment | null };

export type SetupEvent =
  | { type: 'begun'; currency: string; path: Path; before: string | null }
  | { type: 'by_hand' }
  | { type: 'opened' }
  | { type: 'left'; at: number }
  | { type: 'steps_again' }
  | { type: 'fix' }
  | { type: 'heard'; payment: LoggedPayment | null }
  | { type: 'turned_off' }
  | { type: 'back' };

const begun = ({ currency, offered, before }: Begun): Begun => ({ currency, offered, before });
const trying = ({ via, since, ...rest }: Trying): Trying => ({ ...begun(rest), via, since });

export function nextSetup(setup: Setup, event: SetupEvent): Setup {
  if (event.type === 'turned_off') return { step: 'intro' };
  switch (setup.step) {
    case 'intro':
      return event.type === 'begun' ? { step: event.path, currency: event.currency, offered: event.path, before: event.before } : setup;
    case 'one_tap':
    case 'steps':
      if (event.type === 'left') return { step: 'try', ...begun(setup), via: setup.step, since: event.at };
      if (event.type === 'opened') return { ...setup, opened: true };
      if (event.type === 'by_hand') return { step: 'steps', ...begun(setup) };
      if (event.type === 'back') return setup.step === setup.offered ? { step: 'intro' } : { step: setup.offered, ...begun(setup) };
      return setup;
    case 'try':
      if (event.type === 'heard') return { step: 'done', payment: event.payment };
      if (event.type === 'fix') return { step: 'fix', ...trying(setup) };
      if (event.type === 'back' || event.type === 'steps_again') return { step: setup.via, opened: true, ...begun(setup) };
      return setup;
    case 'fix':
      if (event.type === 'heard') return { step: 'done', payment: event.payment };
      if (event.type === 'left') return { step: 'try', ...trying(setup), since: event.at };
      return event.type === 'back' ? { step: 'try', ...trying(setup) } : setup;
    case 'done':
      return setup;
  }
}

const PAYMENT_WAIT_MS = 20_000;

/** What a check finds while the person tries it. A text can arrive without its payment being logged, so that ends the wait too. */
export function whatArrived(setup: Trying, server: ServerSide | null, phone: AutomationStatus | null, now: number): SetupEvent | null {
  if (server?.logging.status === 'not_set_up') return { type: 'turned_off' };
  const payment = server?.lastPayment;
  if (payment && (setup.before === null || Date.parse(payment.loggedAt) > Date.parse(setup.before))) return { type: 'heard', payment };
  const run = phone?.lastRun;
  return run?.result === 'sent' && run.at >= setup.since && now - run.at > PAYMENT_WAIT_MS ? { type: 'heard', payment: null } : null;
}

export const cameEmpty = (setup: Trying, phone: AutomationStatus | null) => phone?.lastRun?.result === 'empty' && phone.lastRun.at >= setup.since;

export const packSetup = (ownerId: string, setup: Setup) => JSON.stringify({ ownerId, setup });

export function unpackSetup(kept: string, ownerId: string): Setup {
  const { ownerId: owner, setup } = JSON.parse(kept) as { ownerId?: string; setup?: Setup };
  return owner === ownerId && setup && setup.step !== 'done' ? setup : { step: 'intro' };
}

export type Status =
  | { kind: 'unfit'; on: boolean }
  | { kind: 'off' }
  | { kind: 'waiting' }
  | { kind: 'on'; payment: LoggedPayment | null }
  | { kind: 'problem'; fix: 'shortcuts' | 'reconnect' | 'again' };

export function automationStatus({ logging, lastPayment }: ServerSide, phone: AutomationStatus | null, setup: Setup, currency: string): Status {
  if (!automationFits(currency)) return { kind: 'unfit', on: logging.status !== 'not_set_up' };
  if (logging.status === 'not_set_up') return { kind: 'off' };
  const last = phone?.lastRun?.result;
  if (phone?.hasRun && (!phone.hasKey || last === 'key_rejected')) return { kind: 'problem', fix: 'reconnect' };
  if (last === 'empty') return { kind: 'problem', fix: 'shortcuts' };
  const phoneWorks = last === 'sent' || last === 'skipped';
  if (logging.problem === 'no_text' && !phoneWorks) return { kind: 'problem', fix: 'shortcuts' };
  if (logging.problem === 'old_key' && !phoneWorks) return { kind: 'problem', fix: phone?.hasRun ? 'reconnect' : 'again' };
  if (logging.status === 'on') return { kind: 'on', payment: lastPayment };
  return phone?.hasKey && (phone.hasRun || setup.step === 'try' || setup.step === 'fix') ? { kind: 'waiting' } : { kind: 'off' };
}

export const UNFIT = { title: 'Not in your currency yet', line: 'For now, Alfred can only read payment texts from Ghana.' };

export type StatusWords = { picture: 'on' | 'off' | 'problem'; title: string; line: string };

export function statusWords(status: Status, now: Date, timeZone?: string): StatusWords {
  switch (status.kind) {
    case 'unfit':
      return { picture: 'off', ...UNFIT };
    case 'off':
      return { picture: 'off', title: 'Let Alfred log for you', line: 'Payment texts go straight to Alfred' };
    case 'waiting':
      return { picture: 'on', title: 'Alfred is ready', line: 'Waiting for your next payment text' };
    case 'on':
      return { picture: 'on', title: 'Alfred is logging for you', line: status.payment ? lastPaymentLine(status.payment, now, timeZone) : 'Waiting for your next payment text' };
    case 'problem':
      return { picture: 'problem', title: 'Texts aren’t coming through', line: status.fix === 'shortcuts' ? 'One setting needs a change' : 'Alfred lost touch with your texts' };
  }
}

const dayIn = (at: Date, timeZone?: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

export const clock = (at: string, timeZone?: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(at)).replace(/\s/g, ' ');

function lastPaymentLine(payment: LoggedPayment, now: Date, timeZone?: string): string {
  const day = dayName(dayIn(new Date(payment.loggedAt), timeZone), dayIn(now, timeZone));
  return `Last payment ${day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day}, ${clock(payment.loggedAt, timeZone)}`;
}

export function paymentWords(payment: LoggedPayment, timeZone?: string) {
  const time = clock(payment.loggedAt, timeZone);
  const amount = money(typedMinor(payment.amount), payment.currency);
  const place = payment.paymentMethod?.trim();
  return {
    title: payment.description || payment.category,
    category: payment.category,
    amount,
    signedAmount: signed(payment.type === 'income' ? '+' : '−', amount),
    detail: [/^Money (?:in|out)$/.test(payment.category) ? null : payment.category, place, time].filter(Boolean).join(' · '),
    from: `${place ? `${place} text` : 'Payment text'} · ${time}`,
  };
}

/** The smallest amount worth sending to try it, as people write it. */
export const oneUnit = (currency: string) => (currency === 'GHS' ? 'GH₵1' : `${currency} 1`);

export const videoLink = (address: string | undefined) => (address && /^https:\/\/\S+$/.test(address) ? address : null);

const LINK_MARKER = 'alfred-link:';

/** Staging sits behind a pass, which the server sends inside the text its web page has people paste. */
export function passIn(paste: string | undefined): string | undefined {
  if (!paste?.startsWith(LINK_MARKER)) return undefined;
  const { pass } = JSON.parse(paste.slice(LINK_MARKER.length)) as { pass?: string };
  return pass || undefined;
}

/** The size the places to tap are measured in. */
export const SCREEN = { width: 721, height: 1568 };

export type Screen = 'new' | 'automation' | 'sender' | 'menu' | 'text' | 'ghs' | 'search' | 'list' | 'action' | 'message' | 'variable' | 'pick' | 'done';

/** One picture of Shortcuts on iOS 27, and where to tap on it: x, y, width and height. */
export type Tap = { screen: Screen; title: string; note?: string; spot?: readonly [number, number, number, number] };

const PICK: Tap[] = [
  { screen: 'message', title: 'Tap Message', spot: [186, 616, 176, 60] },
  { screen: 'variable', title: 'Tap Select Variable', spot: [38, 872, 250, 72] },
  { screen: 'pick', title: 'Tap the blue Message', spot: [260, 652, 202, 56] },
  { screen: 'done', title: 'Yours should look like this', note: 'It saves by itself.' },
];

export const SETUP_TAPS: readonly Tap[] = [
  { screen: 'new', title: 'Tap Automation', spot: [43, 904, 254, 84] },
  { screen: 'automation', title: 'Tap Message', spot: [32, 1276, 657, 117] },
  { screen: 'sender', title: 'Tap the first Sender', spot: [46, 481, 151, 61] },
  { screen: 'menu', title: 'Choose Message', spot: [60, 644, 425, 68] },
  { screen: 'text', title: 'Tap Text', spot: [380, 481, 101, 61] },
  { screen: 'ghs', title: 'Type GHS, then tap the tick', spot: [539, 1360, 175, 84] },
  { screen: 'search', title: 'Tap Search', spot: [68, 1336, 585, 87] },
  { screen: 'list', title: 'Tap Alfred', note: 'Not in the list? Type Alfred.', spot: [32, 716, 657, 108] },
  { screen: 'action', title: 'Tap Log with Alfred', note: 'If it asks for your contacts, tap Don’t Allow.', spot: [32, 247, 657, 102] },
  ...PICK,
];

/** For when Log with Alfred runs without its text. */
export const FIX_TAPS: readonly Tap[] = PICK.map((tap) => (tap.screen === 'message' ? { ...tap, title: 'Tap the word after Log' } : tap));

export const NEW_SHORTCUT = 'shortcuts://create-shortcut';
export const YOUR_SHORTCUT = 'shortcuts://open-shortcut?name=Log%20with%20Alfred';

export type StepCard = { picture: 'messages' | 'alfred' | 'switch' | { typed: string }; title: string; line?: string };

const MESSAGE_LINE = 'Set its Message to Shortcut Input';

/** For iPhones before iOS 27, which there are no pictures of. */
export const setupCards = (currency: string): StepCard[] => [
  { picture: 'messages', title: 'Choose Message', line: 'In Automation, tap +' },
  { picture: { typed: currency }, title: `Message contains ${currency}`, line: 'Then choose Run Immediately' },
  { picture: 'alfred', title: 'Add Log with Alfred', line: MESSAGE_LINE },
];

export const fixCards: StepCard[] = [
  { picture: 'messages', title: 'Open your automation' },
  { picture: 'alfred', title: 'Find Log with Alfred', line: MESSAGE_LINE },
  { picture: 'switch', title: 'Choose Run Immediately' },
];
