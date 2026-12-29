import type { CategoryTone } from './category-look';
import { money, signed, typedMinor } from './money';
import type { ChatChoice, ChatMessage } from './thread';

export const OUT_CHOICES = ['Food', 'Transport', 'People', 'Personal', 'Utilities', 'Social', 'Subscriptions', 'Misc'] as const;
export const IN_CHOICES = ['Salary', 'Gift', 'Refund', 'Other'] as const;
export const BETWEEN_ACCOUNTS = 'Between my accounts';

export type Direction = 'in' | 'out';

/** As on the web: lib/bank/reason-choices.ts. */
export const reasonChoices = (direction: Direction): string[] =>
  direction === 'out' ? [...OUT_CHOICES, BETWEEN_ACCOUNTS] : [...IN_CHOICES.slice(0, -1), BETWEEN_ACCOUNTS, ...IN_CHOICES.slice(-1)];

const ON_CARD = 5;

/** The few that fit on the card. The rest wait behind More. */
export function cardChoices(direction: Direction): { shown: string[]; more: boolean } {
  const all = reasonChoices(direction);
  return all.length > ON_CARD ? { shown: all.slice(0, ON_CARD), more: true } : { shown: all, more: false };
}

export type ChoiceLook = {
  tone: CategoryTone;
  icon: 'cart' | 'car' | 'person.2' | 'person' | 'bolt' | 'wineglass' | 'wifi' | 'ellipsis' | 'arrow.left.arrow.right' | 'creditcard' | 'gift' | 'arrow.uturn.backward' | 'arrow.down.to.line';
};

const LOOKS: Record<string, ChoiceLook> = {
  Food: { tone: 'groceries', icon: 'cart' },
  Transport: { tone: 'transport', icon: 'car' },
  People: { tone: 'eating', icon: 'person.2' },
  Personal: { tone: 'rent', icon: 'person' },
  Utilities: { tone: 'utilities', icon: 'bolt' },
  Social: { tone: 'invest', icon: 'wineglass' },
  Subscriptions: { tone: 'data', icon: 'wifi' },
  Misc: { tone: 'other', icon: 'ellipsis' },
  Salary: { tone: 'other', icon: 'creditcard' },
  Gift: { tone: 'other', icon: 'gift' },
  Refund: { tone: 'other', icon: 'arrow.uturn.backward' },
  Other: { tone: 'other', icon: 'ellipsis' },
  [BETWEEN_ACCOUNTS]: { tone: 'invest', icon: 'arrow.left.arrow.right' },
};
export const choiceLook = (choice: string): ChoiceLook | null => LOOKS[choice] ?? null;

const SOURCES: Record<string, string> = { momo: 'MoMo', gcb: 'GCB card', absa: 'Absa', hubtel: 'Hubtel', other: 'Bank' };
const sourceName = (source: string) => SOURCES[source] ?? source.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

/** In the phone's own timezone. */
export function clockTime(at: string): string {
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return '';
  return `${time.getHours() % 12 || 12}:${String(time.getMinutes()).padStart(2, '0')} ${time.getHours() < 12 ? 'AM' : 'PM'}`;
}

/** What Alfred files a payment under before anyone says what it was. */
const NOT_SAID = new Set(['Money in', 'Money out']);

export type PaymentCard = {
  id: string;
  bankMessageId: string | null;
  transactionId: string | null;
  /** 'pending' isn't in the records yet. */
  status: 'logged' | 'pending' | 'removed';
  kind: Direction | 'between';
  direction: Direction;
  name: string;
  /** Under the name: "Food · MoMo · 1:14 PM". */
  detail: string;
  /** "−GHS 96.00" */
  amount: string;
  /** For the top of a sheet: "Chop Bar · GHS 96.00 · 1:14 PM". */
  about: string;
  category: string | null;
  fee: string | null;
  /** Nobody has said what it was for. */
  asks: boolean;
  canChange: boolean;
  always: { words: string; on: boolean } | null;
  canPutBack: boolean;
};

export const isPaymentCard = (message: Pick<ChatMessage, 'role' | 'notice' | 'moved'>) => message.role === 'assistant' && Boolean(message.notice || message.moved);

/** `picked` is an answer from this phone that a read hasn't brought back yet. */
export function paymentCard(message: ChatMessage, picked?: string): PaymentCard {
  const { notice, paymentNotice } = message;
  const between = picked ? picked === BETWEEN_ACCOUNTS : Boolean(message.moved || notice?.between);
  const moved = between ? message.moved : undefined;
  const receipt = message.receipts?.[0];
  const direction = notice?.direction ?? 'out';
  const removed = message.receiptsGone === true;
  const waiting = paymentNotice?.requiresPurpose === true;
  const pending = !removed && !picked && !between && !receipt && (notice?.pending === true || waiting || notice?.hold === true);

  const said = picked ?? receipt?.category ?? null;
  const category = between || removed || !said || NOT_SAID.has(said) ? null : said;
  const asks = !removed && !between && !picked && (waiting || (receipt !== undefined && NOT_SAID.has(receipt.category)));

  const time = clockTime(notice?.at ?? message.createdAt);
  const name = moved
    ? `${moved.from.name} to ${moved.to.name}`
    : (notice?.party ?? receipt?.item ?? (between ? 'Transfer' : direction === 'in' ? 'Money in' : 'Money out'));
  const plainAmount = moved
    ? money(typedMinor(moved.amount), moved.currency)
    : money(Math.abs(typedMinor(receipt?.amount ?? notice?.amount ?? '0')), receipt?.currency ?? notice?.currency ?? '');
  const fee = moved?.fee ?? notice?.fee;
  const feeMinor = fee ? typedMinor(fee) : 0;

  const bankMessageId = paymentNotice?.bankMessageId ?? null;
  return {
    id: message.id,
    bankMessageId,
    transactionId: receipt?.transactionId ?? null,
    status: removed ? 'removed' : pending ? 'pending' : 'logged',
    kind: between ? 'between' : direction,
    direction,
    name,
    detail: [between ? 'Your accounts' : category, between ? null : sourceName(notice?.source ?? 'other'), time].filter(Boolean).join(' · '),
    amount: between ? plainAmount : signed(direction === 'in' ? '+' : '−', plainAmount),
    about: [name, plainAmount, time].filter(Boolean).join(' · '),
    category,
    fee: feeMinor > 0 && !removed ? signed('−', money(feeMinor, moved?.currency ?? notice?.currency ?? '')) : null,
    asks,
    canChange: bankMessageId !== null && !removed && (asks || between || receipt !== undefined || notice?.pending === true),
    always: message.always && category ? { words: `Always ${category} for ${message.always.payee}`, on: !picked && message.always.on } : null,
    canPutBack: removed && message.canPutBack === true && bankMessageId !== null,
  };
}

/** The choice that's true now, as /api/bank/reason names it. */
export const currentChoice = (card: PaymentCard): string | null => (card.kind === 'between' ? BETWEEN_ACCOUNTS : card.category);

/** What Alfred wants to know about a card besides its category, such as whether it is the same payment as another. */
export function questionOf(text: string): string | null {
  const last = text.trim().split(/(?<=[.?!])\s+/).at(-1) ?? '';
  return last.endsWith('?') ? last : null;
}

export type CardQuestion = { text: string; choices: ChatChoice[] };

const NUMBERS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
export const stackWords = (count: number) => `I logged ${NUMBERS[count - 2] ?? count} payments. What were they for?`;

/** The pile from the top down: cards not swiped yet, then the swiped ones, oldest swipe first. */
export function pile(ids: readonly string[], turned: readonly string[]): string[] {
  return [...ids.filter((id) => !turned.includes(id)), ...turned.filter((id) => ids.includes(id))];
}
