import type { LinePhase, ThreadState } from './message-view';
import { mergeThread, newClientId, PHOTO_TEXT, withoutRemovedNotices, type ChatChoice, type ChatMessage, type ServerMessage } from './thread';
import { undoSave, type Send } from './undo';

/** The conversation as last read. Its choices are 'none' when the newest message has no answers to look up, 'failed' when they couldn't be read. */
export type History = { ok: true; messages: ServerMessage[]; choices: ChatChoice[][] | 'none' | 'failed' } | { ok: false; text: string };

export type TurnBody =
  | { text: string; clientId: string }
  | { decision: 'confirm' | 'cancel'; actionId: string; clientId: string }
  | { choice: string; clientId: string }
  | { photo: string; clientId: string };

export type Turn = { ok: true; messages: ServerMessage[]; choices: ChatChoice[][]; settledActionId?: string; ledgerChanged: boolean } | { ok: false; text: string };

/** What the store needs from the phone and the server, so tests can stand in for both. */
export type ChatIO = {
  history: () => Promise<History>;
  turn: (body: TurnBody, onStep: (step: string) => void) => Promise<Turn>;
  send: Send;
  /** Keeps the copy that's shown while the next launch reads the conversation. */
  keep: (messages: ChatMessage[]) => void;
  /** Payments or budgets may have changed, so the other tabs are out of date. */
  ledgerChanged: () => void;
  feel: (moment: 'sent' | 'saved' | 'failed') => void;
  /** False when Reduce Motion is on: replies then appear whole. */
  revealsWords: () => boolean;
  /** Reads words out when VoiceOver is on: a new reply once, whole, while its words may still be appearing. */
  announce: (text: string) => void;
};

export type ChatState = ThreadState & {
  /** False until this visit's first read lands. Until then the thread is last visit's copy: to read, not to tap. */
  fresh: boolean;
  step: string | null;
  error: string;
  readError: string;
  choicesFailed: boolean;
};

const DEBOUNCE_MS = 400;

const lastReply = (messages: ServerMessage[]) => messages.findLast((message) => message.role === 'assistant');

/**
 * The conversation on this phone: what's shown, what's being sent, and when to read it again. One read counts
 * at a time, the newest; none starts or lands while a turn is being sent, so an older read never covers a newer turn.
 */
export function createChat(io: ChatIO, copy: ChatMessage[]) {
  let state: ChatState = {
    messages: copy, choices: [], busy: false, revealing: null, lines: {}, now: Date.now(),
    fresh: false, step: null, error: '', readError: '', choicesFailed: false,
  };
  const listeners = new Set<() => void>();
  let stopped = false;
  let version = 0;
  let reading: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let readAfterTurn = false;
  let readAt = 0;
  const unseen = new Set<string>();

  function set(patch: Partial<ChatState>) {
    if (stopped) return;
    const changed = patch.messages !== undefined;
    state = { ...state, ...patch, ...(changed ? { now: Date.now() } : {}) };
    if (changed && state.fresh) io.keep(state.messages);
    for (const listener of listeners) listener();
  }
  const change = (id: string, patch: Partial<ChatMessage>) => set({ messages: state.messages.map((message) => (message.id === id ? { ...message, ...patch } : message)) });
  const setLine = (id: string, phase: LinePhase) => set({ lines: { ...state.lines, [id]: phase } });

  function landed(history: History) {
    if (!history.ok) return set({ readError: history.text });
    readAt = Date.now();
    const incoming: ChatMessage[] = history.messages;
    const before = state.fresh ? state.messages : [];
    // A card answered on Telegram or the web comes back without its buttons' id, and loses them here too.
    const open = new Map(incoming.map((message) => [message.id, Boolean(message.actionId)]));
    const current = before.map((message) => (message.actionId && open.get(message.id) === false ? { ...message, actionId: null } : message));
    const messages = mergeThread(withoutRemovedNotices(current, incoming), incoming);
    // A turn's own answer buttons aren't looked up again, so they stay while the question is still the newest.
    const [was, is] = [before.at(-1), messages.at(-1)];
    const kept = was && is && was.id === is.id && (was.actionId ?? null) === (is.actionId ?? null) ? state.choices : [];
    const choices = Array.isArray(history.choices) ? history.choices : kept;
    // Back from the background, a turn that failed may turn out to have been answered.
    const error = messages.some((message) => message.status === 'failed') ? state.error : '';
    set({ fresh: true, messages, choices, choicesFailed: history.choices === 'failed' && !kept.length, readError: '', error });

    const reply = lastReply(messages);
    if (!before.length || !reply || reply.id === lastReply(before)?.id) return;
    io.announce(reply.text);
    if (reply.ledgerChanged !== false) io.ledgerChanged();
  }

  function read(): Promise<void> {
    clearTimeout(timer);
    if (stopped) return Promise.resolve();
    const mine = ++version;
    reading = io.history().then((history) => {
      if (mine !== version || stopped) return;
      reading = null;
      landed(history);
    });
    return reading;
  }

  /** Reads the conversation again: now, with the read already running, or after the turn being sent. */
  function refresh(): Promise<void> {
    if (!state.busy) return reading ?? read();
    readAfterTurn = true;
    return Promise.resolve();
  }

  const missing = () => {
    const missed = [...unseen].some((id) => !state.messages.some((message) => message.id === id));
    unseen.clear();
    return missed;
  };

  /** A new row in the messages table. Alfred's reply to a turn sent from here is usually in the thread already. */
  function inserted(id: string) {
    unseen.add(id);
    if (state.busy) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!state.busy && missing()) void read();
    }, DEBOUNCE_MS);
  }

  async function run(body: TurnBody, said?: string) {
    if (state.busy || !state.fresh || stopped) return;
    readAfterTurn = reading !== null;
    version += 1;
    reading = null;
    const { clientId } = body;
    const isMine = (message: ChatMessage) => message.role === 'user' && message.clientId === clientId;
    const mark = (status: 'sending' | 'failed') => state.messages.map((message) => (isMine(message) ? { ...message, status } : message));
    const pending: ChatMessage[] = said ? [{ id: clientId, role: 'user', text: said, channel: 'web', createdAt: new Date().toISOString(), clientId, status: 'sending', ...('photo' in body ? { photo: body.photo } : {}) }] : [];
    set({ busy: true, step: null, error: '', revealing: null, messages: state.messages.some(isMine) ? mark('sending') : mergeThread(state.messages, pending) });
    io.feel('sent');

    const turn = await io.turn(body, (step) => set({ step }));
    if (stopped) return;
    if (turn.ok) {
      const pressed = 'actionId' in body ? body.actionId : undefined;
      const isAnswered = (id: string | null | undefined) => Boolean(id) && (id === pressed || id === turn.settledActionId);
      const reply = turn.messages.findLast((message) => message.role === 'assistant' && !message.milestone);
      const saves = turn.messages.filter((message) => message.role === 'assistant' && message.receipts?.length);
      set({
        busy: false, step: null, choices: turn.choices, choicesFailed: false,
        messages: mergeThread(state.messages.map((message) => (isAnswered(message.actionId) ? { ...message, settled: true } : message)), turn.messages),
        lines: { ...state.lines, ...Object.fromEntries(saves.map((message) => [message.id, 'counting' as const])) },
        revealing: reply && reply.chart?.kind !== 'month' && io.revealsWords() ? reply.id : null,
      });
      if (reply) io.announce(reply.text);
      if (turn.ledgerChanged) io.ledgerChanged();
      if (saves.length) io.feel('saved');
    } else {
      set({ busy: false, step: null, error: turn.text, messages: mark('failed') });
      // It may have been saved before the answer was lost.
      io.ledgerChanged();
      io.announce(turn.text);
      io.feel('failed');
    }
    if (missing() || readAfterTurn) void read();
  }

  async function save(path: string, method: 'POST' | 'PATCH' | 'DELETE', body: object): Promise<boolean> {
    const result = await io.send(path, method, body).catch(() => ({ ok: false }));
    if (!result.ok) io.feel('failed');
    return result.ok;
  }

  /** An answer Alfred replies to in the conversation, so it's read again. */
  async function answer(path: string, body: object): Promise<boolean> {
    if (!(await save(path, 'POST', body))) return false;
    await (state.busy ? refresh() : read());
    return true;
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refresh,
    /** Reads again only when the last read is older than `ms`. */
    refreshIfOlderThan: (ms: number) => (Date.now() - readAt > ms ? refresh() : undefined),
    inserted,
    say: (text: string) => run({ text, clientId: newClientId() }, text),
    sendPhoto: (photo: string) => run({ photo, clientId: newClientId() }, PHOTO_TEXT),
    decide: (decision: 'confirm' | 'cancel', actionId: string) => run({ decision, actionId, clientId: `${decision}-${actionId}` }),
    choose: (choice: string, label: string) => run({ choice, clientId: newClientId() }, label),
    retry: ({ text, clientId, photo }: ChatMessage) => run(photo ? { photo, clientId: clientId ?? newClientId() } : { text, clientId: clientId ?? newClientId() }, text),
    /** The words are all showing, so what comes with them can follow. */
    revealed: (id: string) => {
      if (state.revealing === id) set({ revealing: null });
    },
    /** The Undo bar ran out. */
    settleLine: (id: string) => {
      if (state.lines[id] === 'counting') setLine(id, 'saved');
    },
    async undo(id: string) {
      const receipts = state.messages.find((message) => message.id === id)?.receipts;
      if (!receipts || state.busy || state.lines[id] !== 'counting') return;
      setLine(id, 'undoing');
      set({ error: '' });
      const undone = await undoSave(receipts, io.send).catch(() => false);
      setLine(id, undone ? 'undone' : 'counting');
      if (!undone) {
        set({ error: 'That couldn’t be undone. Try again.' });
        io.feel('failed');
      }
      io.ledgerChanged();
    },
    /** Set it or Not now on a budget Alfred suggested. False when it couldn't be saved. */
    async answerOffer(id: string, accept: boolean, period: string): Promise<boolean> {
      const offer = state.messages.find((message) => message.id === id)?.budgetOffer;
      if (!offer) return false;
      const { category, minor } = offer;
      const done = accept ? await save('/api/budgets', 'POST', { category, amount: (minor / 100).toFixed(2), period }) : await save('/api/budgets/tracked', 'PATCH', { category });
      if (!done) return false;
      change(id, { budgetOffer: { ...offer, open: false }, budgetSet: accept });
      io.ledgerChanged();
      if (accept) io.feel('saved');
      return true;
    },
    gotIt: (messageId: string) => answer('/api/chat/announcement', { messageId }),
    answerCheckin: (said: 'keep' | 'skip' | 'fresh') => answer('/api/checkins', { answer: said }),
    /** Keeps the store going until the returned function stops it. Nothing lands, is kept or is read after that. */
    start() {
      stopped = false;
      return () => {
        stopped = true;
        version += 1;
        reading = null;
        clearTimeout(timer);
      };
    },
  };
}

export type Chat = ReturnType<typeof createChat>;
