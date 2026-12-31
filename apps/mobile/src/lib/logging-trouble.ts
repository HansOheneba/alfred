import type { AutomationStatus, RunResult } from '../../modules/log-with-alfred/state';

import { automationStatus, letAiRead, type Read, type ServerSide, type Setup, type Status } from './automation-view';
import { dayed, type Row } from './message-view';

/** No React, so the root vitest suite can test it. */

export type Fix = Extract<Status, { kind: 'problem' }>['fix'] | 'needs_ai';

/** Which failure it is, so the same one isn't brought up twice. That something is wrong, and what fixes it, is for `automationStatus` to say. */
export type Failure = {
  fix: Fix;
  /** When the text that failed arrived, or when this was found if nothing noted that. */
  at: number;
  /** Whose clock `at` is by. */
  clock: 'phone' | 'server';
  /** How many wait for a yes to AI. */
  texts: number;
};

/** What Alfred says about it in the thread, `at` the time he brought it up: placed when the text failed, it could be far above newer messages. 'tried': they changed the shortcut, and only the next text can tell whether that worked. */
export type Said = { failure: Failure; at: number; state: 'open' | 'tried' | 'fixed' };

const FIX_IT = 'Fix it';
const WORDS: Record<Fix, (texts: number) => { open: string; button: string; fixed: string }> = {
  shortcuts: () => ({ open: 'Your last payment text reached me empty, so I couldn’t log it.', button: FIX_IT, fixed: 'Your payment texts are reaching me again.' }),
  reconnect: () => ({ open: 'I’ve lost touch with your payment texts, so I’m not logging them.', button: FIX_IT, fixed: 'You’re connected again.' }),
  again: () => ({ open: 'Your payment texts aren’t reaching me, so I’m not logging them.', button: FIX_IT, fixed: 'You’re connected again.' }),
  needs_ai: (texts) =>
    texts === 1
      ? { open: '1 payment text is waiting. I need AI to read it.', button: letAiRead(texts), fixed: 'Thanks. I’m reading it now.' }
      : { open: `${texts} payment texts are waiting. I need AI to read them.`, button: letAiRead(texts), fixed: 'Thanks. I’m reading them now.' },
};

export function saidWords({ failure: { fix, texts }, state }: Said): { text: string; button: string | null } {
  if (state === 'tried') return { text: 'Thanks. I’ll watch for your next payment text.', button: null };
  const { open, button, fixed } = WORDS[fix](texts);
  return state === 'open' ? { text: open, button } : { text: fixed, button: null };
}

export type SaidRow = { said: Said; at: number; day: string | null };
export type ThreadRow = Row | SaidRow;

/** Puts it among the finished rows, so it never counts as a message. */
export function threadRows(rows: Row[], said: Said | null, now: number): ThreadRow[] {
  if (!said) return rows;
  const { at } = said;
  const place = rows.findLastIndex((row) => Date.parse(row.at) <= at) + 1;
  return dayed<Row | Omit<SaidRow, 'day'>>([...rows.slice(0, place), { said, at }, ...rows.slice(place)], Math.max(now, at));
}

type Found = Omit<Failure, 'at'> & { at: number | null };

/** What the phone notes when a text fails that way. */
const NOTED: Partial<Record<Fix, RunResult>> = { shortcuts: 'empty', reconnect: 'key_rejected', needs_ai: 'needs_ai' };

function failureIn(status: Status, { hasKey, lastRun }: AutomationStatus): Found | null {
  if (status.kind !== 'problem' && status.kind !== 'needs_ai') return null;
  const fix = status.kind === 'problem' ? status.fix : status.kind;
  // A run while signed out leaves lastRun as it was, so its time is another text's.
  const at = hasKey && lastRun && lastRun.result === NOTED[fix] ? lastRun.at : null;
  return { fix, at, clock: 'phone', texts: status.kind === 'needs_ai' ? status.texts : 0 };
}

/** The server notes the same run by its own clock, some seconds after the phone does. */
const SAME_RUN_MS = 60_000;

function nothingNewer(known: Failure | null, found: Found): boolean {
  if (known?.fix !== found.fix || found.texts > known.texts) return false;
  if (found.at === null) return true;
  // By one clock any later run is another one, such as a retry right after they changed the shortcut.
  return found.clock === known.clock ? found.at <= known.at : found.at - known.at < SAME_RUN_MS;
}

/** Kept on the phone for each person. */
type Memory = { seen: Failure | null; tried: Failure | null };
const NOTHING: Memory = { seen: null, tried: null };

function remembered(kept: string | null): Memory {
  try {
    return kept ? { ...NOTHING, ...(JSON.parse(kept) as Partial<Memory>) } : NOTHING;
  } catch {
    return NOTHING;
  }
}

/** Stands in for the person's own currency until there's a failure to tell: only one Alfred can't read changes the answer. */
const READABLE = 'GHS';

/** The page the app opens on may have asked just before. */
const JUST_ASKED_MS = 1000;

export type Answer = ServerSide & { ownerId: string; banner: boolean };
export type Reading = { server: Read<Answer>; phone: AutomationStatus | null };

export type LoggingIO = {
  ownerId: string;
  server: () => Promise<Read<Answer>>;
  /** Comes before `phone`, which could otherwise still tell of the last person's texts. */
  leaveLastPerson: () => Promise<void>;
  phone: () => Promise<AutomationStatus>;
  setup: () => Setup;
  currency: () => Promise<string | null>;
  /** When the server last heard of a run with no text, and of one with a key it didn't know. */
  failedAt: () => Promise<{ empty: string | null; rejected: string | null }>;
  /** Lets the phone send the texts that wait for a yes to AI. */
  allowTexts: () => Promise<void>;
  remember: { read: () => string | null; write: (kept: string) => void };
  now: () => number;
};

/** `unseen` while there's trouble they haven't seen in chat. */
export type LoggingState = { said: Said | null; unseen: boolean };

/** The number on Alfred's tab and on the app's icon. The server counts the unread messages. */
export const badgeCount = (unread: number, { unseen }: LoggingState) => unread + (unseen ? 1 : 0);

/** One person's, for one visit. Only the newest reading counts. */
export function createLoggingTrouble(io: LoggingIO) {
  let memory = remembered(io.remember.read());
  let state: LoggingState = { said: null, unseen: false };
  let newest = 0;
  let askedAt = -Infinity;
  let latest: Promise<Reading> | null = null;
  let letting: Promise<boolean> | null = null;
  const listeners = new Set<() => void>();

  function set(said: Said | null, next = memory) {
    const kept = JSON.stringify(next);
    if (kept !== JSON.stringify(memory)) io.remember.write(kept);
    memory = next;
    const unseen = said?.state === 'open' && !nothingNewer(memory.seen, said.failure);
    if (said === state.said && unseen === state.unseen) return;
    state = { said, unseen };
    for (const listener of listeners) listener();
  }

  /** Only someone who saw the trouble is told that it's over. */
  function over(status: Status, { logging }: Answer) {
    // Halfway through setting it up again: nothing is logged yet, so nothing is fixed.
    if (status.kind === 'off' && logging.status !== 'not_set_up') return;
    const { said, unseen } = state;
    const works = status.kind === 'on' || status.kind === 'waiting';
    if (!works || !said || unseen) set(null, NOTHING);
    else set(said.state === 'fixed' ? said : { ...said, state: 'fixed' }, NOTHING);
  }

  async function dated(found: Found, { hasKey, hasRun }: AutomationStatus): Promise<Found> {
    // The server never hears of a run while signed out.
    if (found.at !== null || found.fix === 'needs_ai' || (hasRun && !hasKey)) return found;
    const { empty, rejected } = await io.failedAt();
    const at = found.fix === 'shortcuts' ? empty : rejected;
    return at ? { ...found, at: Date.parse(at), clock: 'server' } : found;
  }

  async function learn(mine: number, { server, phone }: Reading, known?: string) {
    if (mine !== newest) return;
    if (!server.ok || !phone) {
      askedAt = -Infinity;
      return;
    }
    const { body } = server;
    if (body.ownerId !== io.ownerId) return;
    const statusIn = (currency: string) => automationStatus(body, phone, io.setup(), currency);
    const status = statusIn(known ?? READABLE);
    const undated = failureIn(status, phone);
    if (!undated) return over(status, body);
    const found = await dated(undated, phone);
    if (mine !== newest) return;
    const open = state.said?.state === 'open' ? state.said : null;
    if (open && nothingNewer(open.failure, found)) return;
    if (nothingNewer(memory.tried, found)) return set(open ? null : state.said);
    const currency = known ?? (await io.currency());
    if (mine !== newest || !currency) return;
    const sure = statusIn(currency);
    if (!failureIn(sure, phone)) return over(sure, body);
    set({ failure: { ...found, at: found.at ?? io.now() }, at: io.now(), state: 'open' });
  }

  function ask(currency?: string) {
    const mine = ++newest;
    askedAt = io.now();
    const reading = Promise.all([io.server(), io.leaveLastPerson().then(io.phone).catch(() => null)]).then(([server, phone]): Reading => ({ server, phone }));
    latest = reading;
    return { reading, learned: reading.then((next) => learn(mine, next, currency)) };
  }
  const check = () => ask().learned;
  const checkIfOlderThan = (ms: number) => (io.now() - askedAt > ms ? check() : Promise.resolve());

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    check,
    checkIfOlderThan,
    /** The app opened or came back. What was settled last time has been said. */
    arrive() {
      if (state.said && state.said.state !== 'open') set(null);
      return checkIfOlderThan(JUST_ASKED_MS);
    },
    /** For a page that shows the answer itself. Chat learns from it too, so it needn't ask again. */
    read: (currency?: string) => ask(currency).reading,
    /** The same for a page that changed nothing, so an answer from a moment ago will do. */
    glance: () => (latest && io.now() - askedAt <= JUST_ASKED_MS ? latest : ask().reading),
    seen() {
      if (state.said && state.unseen) set(state.said, { ...memory, seen: state.said.failure });
    },
    /** Reconnected. A reading that began before this is out of date. */
    fixed() {
      newest++;
      if (state.said) set({ ...state.said, state: 'fixed' }, NOTHING);
    },
    /** They finished the walkthrough. `failure` is the one they opened it for: another text can fail while they're in it. */
    tried(failure: Failure) {
      // From Settings it can be opened while chat is still saying that something else was fixed.
      if (failure.fix !== 'shortcuts') return;
      const { said } = state;
      set(said?.state === 'open' && nothingNewer(failure, said.failure) ? { ...said, state: 'tried' } : said, { ...memory, tried: failure });
    },
    /** After a yes to AI. The button and a yes given anywhere else can both ask for this. False when the texts still wait. */
    letRead: () =>
      (letting ??= io
        .allowTexts()
        .then(check)
        .then(() => state.said?.state !== 'open')
        .finally(() => (letting = null))),
  };
}

export type LoggingTrouble = ReturnType<typeof createLoggingTrouble>;
