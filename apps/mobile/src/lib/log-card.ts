import { SHORT_MONTHS } from './money';

export type LogItem = {
  kind: 'spent' | 'in' | 'aside';
  amount: string;
  /** What was paid, when that was in another currency. */
  paid: string | null;
  category: string;
  /** What it was, when it isn't just the category's name. */
  description: string | null;
  /** YYYY-MM-DD */
  date: string;
};

/** Payments waiting to be saved, read back from Alfred's words, as lib/web/log-card.ts does for one. */
export type SaveCard = { /** Null when it only asks to save them. */ question: string | null; items: LogItem[] };

const KINDS = { Spent: 'spent', 'Money in': 'in', 'Put aside': 'aside' } as const;
const LINE = /^(?:(\d+)\. )?(Spent|Money in|Put aside): (.+)$/;
const JUST_ASKS = /(^|\n\s*)Save (this|these \d+ transactions)\?$/;

function isoDate(said: string): string | null {
  const match = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(said);
  const month = match ? SHORT_MONTHS.indexOf(match[2]) : -1;
  return match && month >= 0 ? `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[1].padStart(2, '0')}` : null;
}

function readItem(line: string, number: string | undefined): LogItem | null {
  const match = LINE.exec(line);
  if (!match || match[1] !== number) return null;
  const parts = match[3].split(' · ');
  const date = isoDate(parts[parts.length - 1]);
  if (parts.length < 3 || parts.length > 4 || !date) return null;
  const [, amount, paid = null] = /^(.+?)(?: \(paid (.+)\))?$/.exec(parts[0]) ?? [null, parts[0]];
  return { kind: KINDS[match[2] as keyof typeof KINDS], amount, paid, category: parts[1], description: parts.length === 4 ? parts[2] : null, date };
}

export function readSaveCard(text: string): SaveCard | null {
  // Older cards in the thread end in "Confirm or cancel.".
  const lines = text.replace(/\n\nConfirm or cancel\.$/, '').trim().split('\n');
  const first = lines.findIndex((line) => LINE.test(line));
  if (first < 1) return null;
  const listed = lines.slice(first);
  const items = listed.map((line, index) => readItem(line, listed.length > 1 ? String(index + 1) : undefined));
  if (!items.every((item) => item !== null)) return null;
  const question = lines.slice(0, first).join('\n').trim().replace(JUST_ASKS, '');
  // "Bolt → Transport?" says nothing the card doesn't.
  return { question: question.endsWith(` → ${items[0].category}?`) ? null : question || null, items };
}
