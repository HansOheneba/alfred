/** The chat thread's pure parts: no imports, so the root vitest suite can check them against the server's rules. */

/** An answer button under Alfred's message: a choice to send back, or a page of the web app to open. */
export type ChatChoice = { label: string; choice: string; href?: undefined } | { label: string; href: string; choice?: undefined };

/** One payment a reply saved, or a budget, read back from the save. */
export type SaveReceipt = {
  transactionId: string;
  item: string;
  amount: string;
  currency: string;
  category: string;
  date: string;
  budget?: { period: string; previous: string | null };
};

export type CategoryChart = { kind: 'categories' | 'daily'; currency: string; items: { label: string; minor: number }[] };

export type ChartRow = { label: string; minor: number; count: number; previous?: number; ask?: string };

export type DrawnChart = {
  kind: 'chart';
  title: string;
  subtitle: string;
  style: 'bar' | 'line' | 'donut' | 'table';
  by: 'category' | 'merchant' | 'day' | 'week' | 'month';
  measure: 'spending' | 'income' | 'net';
  currency: string;
  rows: ChartRow[];
  totalMinor: number;
  previousTotalMinor?: number;
  previousLabel?: string;
  otherCurrencies?: string[];
};

export type MonthCardRow = { label: string; category: string; minor: number; ask: string; budget?: { spentMinor: number; budgetMinor: number } };
export type MonthCard = { kind: 'month'; currency: string; title: string; span: string; inMinor: number; outMinor: number; rows: MonthCardRow[] };

export type BudgetOffer = { category: string; minor: number; currency: string; open: boolean };

export type WeeklyNote = { card: { weekOf: string; title: string; rows: { label: string; value: string }[] } } | { fresh: true };

export type MilestoneNote =
  | { kind: 'week'; done: string[]; title: string; sub: string; chip: { text: string; tone: 'accent' | 'muted' } | null }
  | { kind: 'goal'; badge: 'first_week' | 'checkins_7' | 'streak_4' | null; title: string; sub: string; streak: number };

export type UpdateIcon = 'sparkle' | 'chat' | 'budgets' | 'bell' | 'bolt' | 'wallet' | 'coins' | 'piggy-bank' | 'chart-up' | 'lock' | 'phone' | 'sliders';
export type TeamAnnouncement = { title: string; gotIt?: true; updates?: { icon: UpdateIcon; heading: string; line: string }[] };

/** A payment Alfred picked up from a text. */
export type PaymentNotice = { source: string; direction: 'in' | 'out'; amount: string; currency: string; party: string | null; at: string; fee?: string; hold?: true; pending?: true; between?: true };

/** Money that went from one of their accounts to another. */
export type MovedCard = { amount: string; currency: string; from: { name: string; source: string }; to: { name: string; source: string }; fee?: string };

/** As /api/chat sends it. */
export type ServerMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  channel: 'web' | 'telegram';
  createdAt: string;
  clientId: string | null;
  chart?: CategoryChart | DrawnChart | MonthCard | null;
  ledgerChanged?: boolean;
  receipts?: SaveReceipt[];
  /** Every payment on the saved line has since been undone or removed. */
  receiptsGone?: boolean;
  budgetOffer?: BudgetOffer;
  checkinAsk?: { date: string; slots: ('morning' | 'commute' | 'evening')[] };
  weekly?: WeeklyNote;
  milestone?: MilestoneNote;
  teamAnnouncement?: TeamAnnouncement;
  paymentNotice?: { bankMessageId: string; requiresPurpose: boolean };
  notice?: PaymentNotice;
  moved?: MovedCard;
  /** Whether the next payment to this payee takes the same category without asking. */
  always?: { payee: string; on: boolean };
  /** A removed payment that can go back into the records. */
  canPutBack?: boolean;
  /** Alfred is waiting for Confirm or Cancel on this message. */
  actionId?: string | null;
  /** The card ran out unanswered, so nothing was saved. */
  cardExpired?: boolean;
};

/** With what only this phone knows about it. */
export type ChatMessage = ServerMessage & {
  status?: 'sending' | 'sent' | 'failed';
  /** The card was answered from here. */
  settled?: boolean;
  budgetSet?: boolean;
  /** Uri of a photo that hasn't got through, so a retry can send it again. */
  photo?: string;
};

export const PHOTO_TEXT = '📷 Screenshot';

/** The server adds the words it read from a photo under the label. */
export const isPhoto = (text: string) => text === PHOTO_TEXT || text.startsWith(`${PHOTO_TEXT}\n`);

/** Same shape the server checks: 8 to 80 letters, digits, - or _. */
export function newClientId(): string {
  const random = () => Math.random().toString(36).slice(2, 10);
  return `ios_${Date.now().toString(36)}_${random()}${random()}`;
}

export function threadKey(message: Pick<ChatMessage, 'id' | 'role' | 'clientId'>): string {
  return message.clientId ? `${message.role}:${message.clientId}` : message.id;
}

function compareThread(left: ChatMessage, right: ChatMessage): number {
  const byTime = left.createdAt.localeCompare(right.createdAt);
  if (byTime !== 0) return byTime;
  if (left.clientId && left.clientId === right.clientId && left.role !== right.role) return left.role === 'user' ? -1 : 1;
  return left.id.localeCompare(right.id);
}

/** Drops bank notices the server took back, judging only the span the fresh read covers. */
export function withoutRemovedNotices(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const oldest = incoming.reduce<string | null>((low, message) => (low === null || message.createdAt < low ? message.createdAt : low), null);
  if (oldest === null) return current;
  const present = new Set(incoming.map(threadKey));
  return current.filter((message) => !(message.role === 'assistant' && message.clientId?.startsWith('bank_notice_') && message.createdAt >= oldest && !present.has(threadKey(message))));
}

/** A payment's card can change after it's sent, and the server leaves out what no longer holds. */
const redrawn = (message: ChatMessage) => (message.notice || message.moved ? { receipts: undefined, receiptsGone: undefined, moved: undefined, always: undefined, canPutBack: undefined } : {});

/** Mirrors lib/accounts/thread.ts: what only this phone knows stays. */
export function mergeThread(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const merged = new Map(current.map((message) => [threadKey(message), message]));
  for (const message of incoming) {
    const key = threadKey(message);
    const previous = merged.get(key);
    const status = message.status ?? 'sent';
    merged.set(
      key,
      previous
        ? {
            ...previous,
            ...redrawn(message),
            ...message,
            text: message.text || previous.text,
            actionId: message.cardExpired ? null : (message.actionId ?? previous.actionId ?? null),
            chart: message.chart ?? previous.chart ?? null,
            settled: message.settled ?? previous.settled,
            status: previous.status === 'failed' && status === 'sent' && message.role === 'user' ? 'failed' : status,
            createdAt: message.createdAt || previous.createdAt,
          }
        : { ...message, status },
    );
  }
  const rows = [...merged.values()].sort(compareThread);
  // Alfred answered it, so it got through after all.
  const answered = new Set(rows.flatMap((message) => (message.role === 'assistant' && message.clientId ? [message.clientId] : [])));
  return rows.map((message) => (message.role === 'user' && message.status === 'failed' && message.clientId && answered.has(message.clientId) ? { ...message, status: 'sent' } : message));
}

/** A card's two answers, as on the web (lib/finance/said-day.ts cardAnswers). */
export function cardAnswers(text: string): { confirm: string; cancel: string } {
  const said = text.trim();
  if (/^\d{1,2} \w{3} hasn't come yet\. Is this from last year\?$/.test(said)) return { confirm: 'Yes, last year', cancel: "No, it's coming up" };
  if (/^Before I log .+ card is still open\. Save it or drop it\?$/.test(said)) return { confirm: 'Save it', cancel: 'Drop it' };
  return { confirm: 'Confirm', cancel: 'Cancel' };
}
