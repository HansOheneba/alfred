import { readLogCard, type LogCard } from './log-card';
import { cardAnswers, PHOTO_TEXT, type BudgetOffer, type CategoryChart, type ChatChoice, type ChatMessage, type DrawnChart, type MilestoneNote, type MonthCard, type SaveReceipt, type TeamAnnouncement, type WeeklyNote } from './thread';

/** Where a saved line stands. Only a save that arrived in this visit counts down, and only until its bar runs out. */
export type LinePhase = 'counting' | 'undoing' | 'undone' | 'saved';

export type ThreadState = {
  messages: ChatMessage[];
  /** Answer buttons for the newest message. */
  choices: ChatChoice[][];
  /** A turn is on its way to Alfred or being worked out. */
  busy: boolean;
  /** The reply whose words are still appearing. */
  revealing: string | null;
  /** Saved lines from this visit, by message id; any other line is simply saved. */
  lines: Readonly<Record<string, LinePhase>>;
  /** When the thread last changed, for what "just arrived" means. */
  now: number;
};

type TapChoice = Extract<ChatChoice, { choice: string }>;

/** What hangs under Alfred's words, whichever view they get. */
export type Extras = { receipts?: { items: SaveReceipt[]; phase: LinePhase }; weekly?: Extract<WeeklyNote, { card: unknown }>['card']; chart?: CategoryChart | DrawnChart; choices?: ChatChoice[] };

export type MessageView =
  | { kind: 'user'; canRetry: boolean }
  | { kind: 'milestone'; note: MilestoneNote; justArrived: boolean }
  | { kind: 'month'; card: MonthCard }
  | { kind: 'arriving' }
  | { kind: 'teamAnnouncement'; note: TeamAnnouncement; extras: Extras }
  | { kind: 'decision'; actionId: string; card: LogCard | null; answers: { confirm: string; cancel: string }; choices: TapChoice[]; extras: Extras }
  | { kind: 'budgetOffer'; offer: BudgetOffer; extras: Extras }
  | { kind: 'receiptOnly'; extras: Extras }
  | { kind: 'text'; note: 'notSaved' | 'budgetSet' | null; extras: Extras };

const newest = <T>(items: T[]): T | undefined => items[items.length - 1];

/** A card from the last two minutes plays its motion; an older one sits still. */
const justArrived = (message: ChatMessage, now: number) => now - Date.parse(message.createdAt) < 120_000;

/** The newest card keeps its buttons while the conversation goes on; answering it never hands them back to an older one. */
function liveActionId(messages: ChatMessage[]): string | null {
  const card = newest(messages.filter((message) => message.role === 'assistant' && message.actionId));
  return card?.actionId && !card.settled ? card.actionId : null;
}

/** The taps that belong to one open card, such as "Another category" beside "Bolt → Transport?". */
const cardChoices = (choices: ChatChoice[][], actionId: string) => choices.flat().filter((item): item is TapChoice => item.choice?.startsWith(`m:${actionId}:`) === true);

export const isSuggested = (item: ChatChoice) => item.choice !== undefined && (/:[rp]$/.test(item.choice) || item.label.startsWith('Yes') || item.label.startsWith('My own'));

function canRetry(message: ChatMessage, thread: ThreadState): boolean {
  if (thread.busy || !message.clientId || message.status === 'sending') return false;
  // Sending the words "📷 Screenshot" instead of the photo would only confuse Alfred.
  if (message.text === PHOTO_TEXT && !message.photo) return false;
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

/** Which view a message gets, in the web's order of precedence (app/chat/chat-panel.tsx). Null while a milestone waits for the words before it. */
export function viewOf(message: ChatMessage, thread: ThreadState): MessageView | null {
  if (message.milestone) {
    const fresh = justArrived(message, thread.now);
    return thread.revealing && fresh ? null : { kind: 'milestone', note: message.milestone, justArrived: fresh };
  }
  if (message.role === 'user') return { kind: 'user', canRetry: canRetry(message, thread) };
  if (message.chart?.kind === 'month') return { kind: 'month', card: message.chart };
  if (message.id === thread.revealing) return { kind: 'arriving' };

  const extras = extrasOf(message, thread);
  const { actionId } = message;
  const open = actionId && !message.settled ? actionId : null;
  const live = open !== null && open === liveActionId(thread.messages);
  if (message.teamAnnouncement) return { kind: 'teamAnnouncement', note: message.teamAnnouncement, extras };
  if (live) return { kind: 'decision', actionId: open, card: readLogCard(message.text), answers: cardAnswers(message.text), choices: cardChoices(thread.choices, open), extras };
  if (message.budgetOffer?.open) return { kind: 'budgetOffer', offer: message.budgetOffer, extras };
  if (message.receipts?.some((receipt) => receipt.budget)) return { kind: 'receiptOnly', extras };
  const notSaved = (message.cardExpired && !message.settled) || (open !== null && !cardChoices(thread.choices, open).length);
  return { kind: 'text', note: notSaved ? 'notSaved' : message.budgetSet ? 'budgetSet' : null, extras };
}

export type Row = { message: ChatMessage; view: MessageView };

export const rowsOf = (thread: ThreadState): Row[] =>
  thread.messages.flatMap((message) => {
    const view = viewOf(message, thread);
    return view ? [{ message, view }] : [];
  });
