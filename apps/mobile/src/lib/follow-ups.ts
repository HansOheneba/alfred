import type { ThreadState } from './message-view';
import type { ChatMessage } from './thread';

/** A chip above the message box. One that fills puts its words in the box to finish; the rest send. */
export type Suggestion = { label: string; text: string; fill?: boolean };

const ADD_EXPENSE: Suggestion = { label: 'Add expense', text: 'Spent ', fill: true };
const ADD_INCOME: Suggestion = { label: 'Add income', text: 'Received ', fill: true };
export const CATCH_UP: Suggestion = { label: 'Catch up on this week', text: 'This week I spent ', fill: true };

const AFTER_SUMMARY: Suggestion[] = [
  { label: 'Break it down', text: 'Break that down by category' },
  { label: 'Compare with last month', text: 'How does this compare with last month?' },
  { label: 'Tips to spend less', text: 'Any tips to spend less?' },
];

const AFTER_ANYTHING_ELSE: Suggestion[] = [
  { label: "How's my month?", text: "How's my month looking?" },
  { label: "Where's my money going?", text: 'Where is my money going this month?' },
];

/** A reply with a chart is a summary worth digging into; anything else leads with recording. */
export function followUpsFor(last: Pick<ChatMessage, 'chart'> | undefined): Suggestion[] {
  return last?.chart ? [...AFTER_SUMMARY, ADD_EXPENSE, ADD_INCOME] : [ADD_EXPENSE, ADD_INCOME, ...AFTER_ANYTHING_ELSE];
}

/** What lunch costs, written the way each place writes it, as lib/finance/example-money.ts works it out on the web. */
const LUNCH: Record<string, string> = {
  USD: '$12', EUR: '€12', GBP: '£10', CHF: 'CHF 20', CAD: '$15', AUD: '$18', NZD: '$18', SGD: '$10', HKD: '$60', JPY: '￥1,000', KRW: '₩10,000',
  CNY: '¥40', INR: '₹300', PKR: 'Rs 800', BDT: '৳300', LKR: 'Rs 1,500', IDR: 'Rp 50,000', PHP: '₱250', VND: '₫60,000', THB: '฿150', MYR: 'RM 20',
  TWD: '$150', PLN: '40 zł', CZK: '200 Kč', HUF: '3000 Ft', RON: 'lei 40', SEK: '120 kr', NOK: '150 kr', DKK: '100 kr.', ISK: 'kr 2,500', TRY: '₺300',
  UAH: '250 ₴', RUB: '₽600', BRL: 'R$ 40', MXN: '$150', ARS: '$10,000', CLP: '$8,000', COP: '$25,000', PEN: 'PEN 30', ZAR: 'R 100', NGN: '₦3,000',
  GHS: 'GH₵50', KES: 'Ksh 500', UGX: 'USh 15,000', TZS: 'TSh 10,000', RWF: 'RF 4,000', ETB: 'ETB 300', EGP: 'E£200', MAD: 'MAD 70', XOF: 'F CFA 2,500',
  XAF: 'FCFA 2,500', AED: 'AED 40', SAR: 'SAR 40', QAR: 'QAR 40', ILS: '₪50',
};

/** Ways to start a first chat. The example is in their own currency; until that's known it goes without one. */
export function startersFor(currency: string | undefined): Suggestion[] {
  const spend = currency ? `Spent ${LUNCH[currency] ?? `${currency} 20`} on lunch` : null;
  return [
    { label: spend ?? 'Spent on lunch', text: spend ?? 'Spent ', fill: true },
    { label: 'Got paid today', text: 'Got paid ', fill: true },
    { label: 'What can you do?', text: 'What can you do?' },
  ];
}

/** What sits above the message box: ways to start, an answer Alfred is waiting for, or things to ask next. */
export type Prompt = { kind: 'welcome' } | { kind: 'checkin' } | { kind: 'freshStart' } | { kind: 'followUps'; suggestions: Suggestion[] };

export function promptFor(thread: ThreadState & { fresh: boolean }, draftEmpty: boolean): Prompt | null {
  if (!thread.fresh) return null;
  const last = thread.messages[thread.messages.length - 1];
  if (!last) return { kind: 'welcome' };
  const waiting = last.actionId && !last.settled;
  if (last.role !== 'assistant' || waiting || thread.busy || thread.revealing || thread.choices.length || !draftEmpty) return null;
  if (last.checkinAsk) return { kind: 'checkin' };
  if (last.weekly && 'fresh' in last.weekly) return { kind: 'freshStart' };
  return { kind: 'followUps', suggestions: followUpsFor(last) };
}
