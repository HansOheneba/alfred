import { readSaveCard, type SaveCard } from './log-card';
import { dayName } from './money';
import { isPaymentCard, paymentCard, questionOf, type CardQuestion, type PaymentCard } from './payment-card';
import { cardAnswers, isPhoto, threadKey, type BudgetOffer, type CategoryChart, type ChatChoice, type ChatMessage, type DrawnChart, type MilestoneNote, type MonthCard, type SaveReceipt, type TeamAnnouncement, type WeeklyNote } from './thread';

export type LinePhase = 'counting' | 'undoing' | 'undone' | 'saved';

/** An answer to "What was it for?" on its way: `saved` once the server has it, until a read brings it back. */
export type Filing = { choice: string; saved: boolean };

export type ThreadState = {
  messages: ChatMessage[];
  /** Answer buttons for the newest message. */
  choices: ChatChoice[][];
  busy: boolean;
  /** Id of the reply whose words are still appearing. */
  revealing: string | null;
  /** Saves from this visit, by message id; any other line is 'saved'. */
  lines: Readonly<Record<string, LinePhase>>;
  /** By message id. */
  filing: Readonly<Record<string, Filing>>;
  /** Payments whose change didn't go through, by message id, with the category it was for. */
  trouble: Readonly<Record<string, { choice: string | null; text: string }>>;
  /** When the thread last changed; justArrived measures from it. */
  now: number;
};

type TapChoice = Extract<ChatChoice, { choice: string }>;

export type Extras = { receipts?: { items: SaveReceipt[]; phase: LinePhase }; weekly?: Extract<WeeklyNote, { card: unknown }>['card']; chart?: CategoryChart | DrawnChart; choices?: ChatChoice[] };

/** One payment on its card. */
export type PaymentView = { card: PaymentCard; trouble: string | null; justArrived: boolean; /** Its day, when that isn't the day it's shown under. */ day: string | null };

export type MessageView =
  | { kind: 'user'; canRetry: boolean }
  | { kind: 'milestone'; note: MilestoneNote; justArrived: boolean }
  | { kind: 'month'; card: MonthCard }
  | ({ kind: 'payment'; question: CardQuestion | null; /** Two or more waiting for a category, this one first. */ waiting: PaymentView[] } & PaymentView)
  | { kind: 'arriving' }
  | { kind: 'teamAnnouncement'; note: TeamAnnouncement; extras: Extras }
  | { kind: 'decision'; actionId: string; card: SaveCard | null; answers: { confirm: string; cancel: string }; choices: TapChoice[]; extras: Extras }
  | { kind: 'budgetOffer'; offer: BudgetOffer; extras: Extras }
  | { kind: 'receiptOnly'; extras: Extras }
  | { kind: 'text'; /** Payments it asked to save, now answered or run out. */ card: SaveCard | null; note: 'notSaved' | 'budgetSet' | null; extras: Extras };

const newest = <T>(items: T[]): T | undefined => items[items.length - 1];

/** Only a card this new plays its motion, as on the web. */
const justArrived = (message: ChatMessage, now: number) => now - Date.parse(message.createdAt) < 120_000;

/** Only the newest card has buttons; answering it never hands them back to an older one. */
function liveActionId(messages: ChatMessage[]): string | null {
  const card = newest(messages.filter((message) => message.role === 'assistant' && message.actionId));
  return card?.actionId && !card.settled ? card.actionId : null;
}

/** The taps that belong to one open card, such as "Another category" beside "Bolt → Transport?". */
const cardChoices = (choices: ChatChoice[][], actionId: string) => choices.flat().filter((item): item is TapChoice => item.choice?.startsWith(`m:${actionId}:`) === true);

export const isSuggested = (item: ChatChoice) => item.choice !== undefined && (/:[rp]$/.test(item.choice) || item.label.startsWith('Yes') || item.label.startsWith('My own'));

function canRetry(message: ChatMessage, thread: ThreadState): boolean {
  if (thread.busy || !message.clientId || message.status === 'sending') return false;
  // Without the photo, a retry would send the words "📷 Screenshot".
  if (isPhoto(message.text) && !message.photo) return false;
  return message.status === 'failed' || message === newest(thread.messages);
}

function extrasOf(message: ChatMessage, thread: ThreadState): Extras {
  const waiting = Boolean(message.actionId && !message.settled);
  return {
    ...(message.receipts?.length ? { receipts: { items: message.receipts, phase: message.receiptsGone ? 'undone' : (thread.lines[message.id] ?? 'saved') } } : {}),
    ...(message.weekly && 'card' in message.weekly ? { weekly: message.weekly.card } : {}),
    ...(message.chart && message.chart.kind !== 'month' ? { chart: message.chart } : {}),
    ...(message === newest(thread.messages) && !waiting && !thread.busy && thread.choices.length ? { choices: thread.choices.flat() } : {}),
  };
}

function paymentView(message: ChatMessage, thread: ThreadState): Extract<MessageView, { kind: 'payment' }> {
  const card = paymentCard(message, thread.filing[message.id]?.choice);
  const asked = !card.asks && message === newest(thread.messages) && !thread.busy ? thread.choices.flat() : [];
  const words = asked.length ? questionOf(message.text) : null;
  return { kind: 'payment', card, question: words ? { text: words, choices: asked } : null, trouble: thread.trouble[message.id]?.text ?? null, justArrived: justArrived(message, thread.now), day: null, waiting: [] };
}

/** In the web's order of precedence (app/chat/chat-panel.tsx). Null while a milestone waits for the words before it. */
export function viewOf(message: ChatMessage, thread: ThreadState): MessageView | null {
  if (message.milestone) {
    const fresh = justArrived(message, thread.now);
    return thread.revealing && fresh ? null : { kind: 'milestone', note: message.milestone, justArrived: fresh };
  }
  if (message.role === 'user') return { kind: 'user', canRetry: canRetry(message, thread) };
  if (isPaymentCard(message)) return paymentView(message, thread);
  if (message.chart?.kind === 'month') return { kind: 'month', card: message.chart };
  if (message.id === thread.revealing) return { kind: 'arriving' };

  const extras = extrasOf(message, thread);
  const { actionId } = message;
  const open = actionId && !message.settled ? actionId : null;
  const live = open !== null && open === liveActionId(thread.messages);
  if (message.teamAnnouncement) return { kind: 'teamAnnouncement', note: message.teamAnnouncement, extras };
  if (live) return { kind: 'decision', actionId: open, card: readSaveCard(message.text), answers: cardAnswers(message.text), choices: cardChoices(thread.choices, open), extras };
  if (message.budgetOffer?.open) return { kind: 'budgetOffer', offer: message.budgetOffer, extras };
  if (message.receipts?.some((receipt) => receipt.budget)) return { kind: 'receiptOnly', extras };
  const notSaved = (message.cardExpired && !message.settled) || (open !== null && !cardChoices(thread.choices, open).length);
  return { kind: 'text', card: readSaveCard(message.text), note: notSaved ? 'notSaved' : message.budgetSet ? 'budgetSet' : null, extras };
}

export type Row = { message: ChatMessage; view: MessageView; /** When it happened, which for a deck is its newest payment. */ at: string; /** On the first row of each day. */ day: string | null };

type Undated = Omit<Row, 'at' | 'day'>;
/** A list of waiting payments keeps its key as the ones in front are answered. */
export function rowKey({ message, view }: Undated): string {
  const oldest = view.kind === 'payment' ? view.waiting.at(-1) : undefined;
  return oldest ? `waiting:${oldest.card.id}` : threadKey(message);
}

type PaymentRow = { message: ChatMessage; view: Extract<MessageView, { kind: 'payment' }> };

const isPayment = (row: Undated): row is PaymentRow => row.view.kind === 'payment';

/** The newest in front, after any whose answer didn't save. */
const inTurn = (rows: PaymentRow[]) => [...rows].reverse().sort((a, b) => Number(b.view.trouble !== null) - Number(a.view.trouble !== null));

/** Logged payments waiting for a category share one row, where the newest of them is. Answered ones between them keep their own. */
function stacked(rows: Undated[], now: number): (Undated & { at: string })[] {
  const out: (Undated & { at: string })[] = [];
  for (let start = 0, end = 0; start < rows.length; start = end) {
    end = start + 1;
    while (isPayment(rows[start]) && end < rows.length && isPayment(rows[end])) end++;
    const run = rows.slice(start, end);
    const waiting = run.filter(isPayment).filter(({ view: { card } }) => card.asks && card.status === 'logged');
    const last = newest(waiting);
    for (const row of run) {
      const at = row.message.createdAt;
      if (waiting.length < 2 || !waiting.some((item) => item === row)) out.push({ ...row, at });
      else if (row === last) out.push({ ...deck(waiting, localDay(at), localDay(now)), at });
    }
  }
  return out;
}

function deck(rows: PaymentRow[], shownUnder: string, today: string): PaymentRow {
  const turns = inTurn(rows);
  const waiting = turns.map(({ message, view: { card, trouble, justArrived } }): PaymentView => {
    const day = localDay(message.createdAt);
    return { card, trouble, justArrived, day: day === shownUnder ? null : dayName(day, today) };
  });
  return { message: turns[0].message, view: { ...turns[0].view, waiting } };
}

/** YYYY-MM-DD in the phone's own timezone. */
export function localDay(at: string | number): string {
  const day = new Date(at);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}

/** Once a card's payments are saved, the lines right after it say so with Undo. Saying them twice is clutter. */
function savedBelow(card: SaveCard, next: ChatMessage | undefined): boolean {
  const saved = next?.receipts?.map(({ item }) => item.toLowerCase()) ?? [];
  return saved.length === card.items.length && card.items.every(({ description, category }) => saved.includes((description ?? category).toLowerCase()));
}

/** Says the day on the first row of each. */
export function dayed<T extends { at: string | number }>(rows: T[], now: number): (T & { day: string | null })[] {
  let last = '';
  return rows.map((row) => {
    const day = localDay(row.at);
    const first = day !== last;
    last = day;
    return { ...row, day: first ? dayName(day, localDay(now)) : null };
  });
}

export function rowsOf(thread: ThreadState): Row[] {
  const rows = thread.messages.flatMap((message, index) => {
    const view = viewOf(message, thread);
    if (!view || (view.kind === 'text' && view.card && savedBelow(view.card, thread.messages[index + 1]))) return [];
    return [{ message, view }];
  });
  return dayed(stacked(rows, thread.now), thread.now);
}
