import { readSaveCard } from './log-card';
import type { Filing, LinePhase, ThreadState } from './message-view';
import { currentChoice, isPaymentCard, paymentCard } from './payment-card';
import { mergeThread, newClientId, PHOTO_TEXT, withoutRemovedNotices, type ChatChoice, type ChatMessage, type ServerMessage } from './thread';
import { undoSave, type Send } from './undo';

/** `choices` is 'none' when the newest message has no answers to look up, 'failed' when they couldn't be read. */
export type History = { ok: true; messages: ServerMessage[]; choices: ChatChoice[][] | 'none' | 'failed' } | { ok: false; text: string };

export type TurnBody =
  | { text: string; clientId: string }
  | { decision: 'confirm' | 'cancel'; actionId: string; clientId: string }
  | { choice: string; clientId: string }
  | { photo: string; clientId: string };

export type Turn = { ok: true; messages: ServerMessage[]; choices: ChatChoice[][]; settledActionId?: string; ledgerChanged: boolean } | { ok: false; text: string };

export type ChatIO = {
  /** True when this person lets the AI have their data. Otherwise asks them, before anything is sent. */
  allowed: () => true | Promise<boolean>;
  history: () => Promise<History>;
  turn: (body: TurnBody, onStep: (step: string) => void) => Promise<Turn>;
  send: Send;
  /** Keeps the copy that's shown while the next launch reads the conversation. */
  keep: (messages: ChatMessage[]) => void;
  ledgerChanged: () => void;
  feel: (moment: 'sent' | 'picked' | 'saved' | 'failed') => void;
  /** False when Reduce Motion is on: replies then appear whole. */
  revealsWords: () => boolean;
  /** Reads words out when VoiceOver is on. */
  announce: (text: string) => void;
};

export type ChatState = ThreadState & {
  /** False until this visit's first read lands: the thread is last visit's copy, to read but not to tap. */
  fresh: boolean;
  step: string | null;
  error: string;
  readError: string;
  choicesFailed: boolean;
};

const DEBOUNCE_MS = 400;
const NOT_SAVED = 'That didn’t save. Try again.';

function without<T>(record: Readonly<Record<string, T>>, id: string): Record<string, T> {
  const { [id]: _gone, ...rest } = record;
  return rest;
}

const lastReply = (messages: ServerMessage[]) => messages.findLast((message) => message.role === 'assistant');

/**
 * Only the newest read counts, and none starts or lands while a turn is being sent, so an older read never
 * covers a newer turn.
 */
export function createChat(io: ChatIO, copy: ChatMessage[]) {
  let state: ChatState = {
    messages: copy, choices: [], busy: false, revealing: null, lines: {}, filing: {}, trouble: {}, now: Date.now(),
    fresh: false, step: null, error: '', readError: '', choicesFailed: false,
  };
  const listeners = new Set<() => void>();
  let stopped = false;
  let version = 0;
  let reading: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let readAfterTurn = false;
  let readAt = 0;
  let waitingForTurn: (() => void)[] = [];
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

  const find = (id: string) => state.messages.find((message) => message.id === id);
  /** What the server last said this payment was for. */
  const filedAs = (id: string) => {
    const message = find(id);
    return message && isPaymentCard(message) ? currentChoice(paymentCard(message)) : null;
  };

  function landed(history: History) {
    if (!history.ok) return set({ readError: history.text });
    readAt = Date.now();
    const incoming: ChatMessage[] = history.messages;
    const before = state.fresh ? state.messages : [];
    // A card answered on Telegram or the web comes back without its actionId, and mergeThread would keep the old one.
    const open = new Map(incoming.map((message) => [message.id, Boolean(message.actionId)]));
    const current = before.map((message) => (message.actionId && open.get(message.id) === false ? { ...message, actionId: null } : message));
    const messages = mergeThread(withoutRemovedNotices(current, incoming), incoming);
    // A read may not bring a turn's answer buttons again, so they stay while the question is still the newest.
    const [was, is] = [before.at(-1), messages.at(-1)];
    const kept = was && is && was.id === is.id && (was.actionId ?? null) === (is.actionId ?? null) ? state.choices : [];
    const choices = Array.isArray(history.choices) ? history.choices : kept;
    // A turn that failed here may have been answered after all.
    const error = messages.some((message) => message.status === 'failed') ? state.error : '';
    // No read lands from before an answer was saved, so this one has it, or something newer.
    const filing = Object.fromEntries(Object.entries(state.filing).filter(([, item]) => !item.saved));
    set({ fresh: true, messages, choices, choicesFailed: history.choices === 'failed' && !kept.length, readError: '', error, filing });
    set({ trouble: Object.fromEntries(Object.entries(state.trouble).filter(([id, { choice }]) => choice && filedAs(id) !== choice && !find(id)?.receiptsGone)) });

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

  /** Joins a read already running, and waits for a turn being sent. */
  function refresh(): Promise<void> {
    if (!state.busy) return reading ?? read();
    readAfterTurn = true;
    return Promise.resolve();
  }

  /** The server's answer after a change made here. A turn being sent goes first. */
  function readAgain(): Promise<void> {
    if (!state.busy) return read();
    readAfterTurn = true;
    return new Promise((done) => void waitingForTurn.push(done));
  }

  const missing = () => {
    const missed = [...unseen].some((id) => !state.messages.some((message) => message.id === id));
    unseen.clear();
    return missed;
  };

  /** The live connection also reports rows from turns sent here, which are usually in the thread already. */
  function inserted(id: string) {
    unseen.add(id);
    if (state.busy) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!state.busy && missing()) void read();
    }, DEBOUNCE_MS);
  }

  const canSend = () => !state.busy && state.fresh && !stopped;

  /** `onSend` runs once it's really going, so words that weren't sent stay where they are. */
  async function run(body: TurnBody, said?: string, onSend?: () => void) {
    if (!canSend()) return;
    const allowed = io.allowed();
    if (allowed !== true && (!(await allowed) || !canSend())) return;
    onSend?.();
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
        revealing: reply && reply.chart?.kind !== 'month' && !readSaveCard(reply.text) && io.revealsWords() ? reply.id : null,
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
    const waiting = waitingForTurn;
    waitingForTurn = [];
    if (missing() || readAfterTurn) void read().then(() => waiting.forEach((done) => done()));
  }

  async function save(path: string, method: 'POST' | 'PATCH' | 'DELETE', body: object): Promise<boolean> {
    const result = await io.send(path, method, body).catch(() => ({ ok: false }));
    if (!result.ok) io.feel('failed');
    return result.ok;
  }

  type Reply = Awaited<ReturnType<Send>>;
  const reply = (path: string, body: object): Promise<Reply> => io.send(path, 'POST', body).catch(() => ({ ok: false, status: 0 }));

  function complain(id: string, choice: string | null, { status, text }: Reply) {
    const words = (status >= 400 && status < 500 && text) || NOT_SAVED;
    set({ trouble: { ...state.trouble, [id]: { choice, text: words } } });
    io.feel('failed');
    io.announce(words);
  }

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
    refreshIfOlderThan: (ms: number) => (Date.now() - readAt > ms ? refresh() : undefined),
    inserted,
    say: (text: string, onSend?: () => void) => run({ text, clientId: newClientId() }, text, onSend),
    sendPhoto: (photo: string) => run({ photo, clientId: newClientId() }, PHOTO_TEXT),
    decide: (decision: 'confirm' | 'cancel', actionId: string) => run({ decision, actionId, clientId: `${decision}-${actionId}` }),
    choose: (choice: string, label: string) => run({ choice, clientId: newClientId() }, label),
    retry: ({ text, clientId, photo }: ChatMessage) => run(photo ? { photo, clientId: clientId ?? newClientId() } : { text, clientId: clientId ?? newClientId() }, text),
    revealed: (id: string) => {
      if (state.revealing === id) set({ revealing: null });
    },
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
    /** Says what a payment was for. Shown at once; if the answer is lost on the way, the server's own record decides. */
    async file(id: string, choice: string): Promise<boolean> {
      const bankMessageId = find(id)?.paymentNotice?.bankMessageId;
      const underWay = state.filing[id];
      if (!bankMessageId || !state.fresh || stopped || (underWay && (!underWay.saved || underWay.choice === choice))) return false;
      const show = (item: Filing) => set({ filing: { ...state.filing, [id]: item } });
      set({ trouble: without(state.trouble, id) });
      show({ choice, saved: false });
      io.feel('picked');
      const result = await reply('/api/bank/reason', { bankMessageId, choice });
      if (stopped) return result.ok;
      if (result.ok) {
        show({ choice, saved: true });
        io.ledgerChanged();
        void readAgain();
        return true;
      }
      await readAgain();
      if (stopped) return false;
      set({ filing: without(state.filing, id) });
      // Saved before the answer was lost, or already answered this way on another device.
      if (filedAs(id) === choice) {
        io.ledgerChanged();
        return true;
      }
      if (!find(id)?.receiptsGone) complain(id, choice, result);
      return false;
    },
    async setAlways(id: string, on: boolean): Promise<void> {
      const message = find(id);
      if (!message?.always || !message.paymentNotice || !state.fresh || state.filing[id]) return;
      const { always, paymentNotice } = message;
      change(id, { always: { ...always, on } });
      set({ trouble: without(state.trouble, id) });
      const result = await reply('/api/bank/reason/always', { bankMessageId: paymentNotice.bankMessageId, on });
      if (!result.ok) change(id, { always });
      await readAgain();
      if (!result.ok && find(id)?.always?.on === always.on) complain(id, null, result);
    },
    async putBack(id: string): Promise<void> {
      const bankMessageId = find(id)?.paymentNotice?.bankMessageId;
      if (!bankMessageId || !state.fresh) return;
      set({ trouble: without(state.trouble, id) });
      const result = await reply('/api/bank/reason/restore', { bankMessageId });
      if (result.ok) {
        change(id, { receiptsGone: undefined, canPutBack: undefined });
        io.feel('picked');
      }
      io.ledgerChanged();
      await readAgain();
      if (!result.ok && find(id)?.receiptsGone) complain(id, null, result);
    },
    /** Takes a logged payment out of the records. */
    async remove(id: string): Promise<boolean> {
      const receipts = find(id)?.receipts;
      if (!receipts?.length || !state.fresh) return false;
      const removed = await undoSave(receipts, io.send).catch(() => false);
      if (removed) change(id, { receiptsGone: true });
      else io.feel('failed');
      io.ledgerChanged();
      void readAgain();
      return removed;
    },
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
    /** Returns a stop: nothing lands, is kept or is read after it. */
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
