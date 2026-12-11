import { SHORT_MONTHS } from './money';

/** One payment waiting on Confirm, read back from the card Alfred wrote for it, as lib/web/log-card.ts does on the web. */
export type LogCard = {
  question: string;
  kind: 'spent' | 'in' | 'aside';
  amount: string;
  category: string;
  /** What it was, when it isn't just the category's name. */
  description: string | null;
  /** YYYY-MM-DD */
  date: string;
};

const KINDS = { Spent: 'spent', 'Money in': 'in', 'Put aside': 'aside' } as const;
const LINE = /^(Spent|Money in|Put aside): (.+)$/;

function isoDate(said: string): string | null {
  const match = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(said);
  const month = match ? SHORT_MONTHS.indexOf(match[2]) : -1;
  return match && month >= 0 ? `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[1].padStart(2, '0')}` : null;
}

/** Null for any card that isn't a single payment: it keeps showing its words. */
export function readLogCard(text: string): LogCard | null {
  // Cards written before the buttons spoke for themselves end in "Confirm or cancel.".
  const lines = text.replace(/\n\nConfirm or cancel\.$/, '').trim().split('\n');
  const question = lines.slice(0, -1);
  const match = LINE.exec(lines[lines.length - 1]);
  if (!match || !question.length || question.some((line) => LINE.test(line) || /^\d+\. /.test(line))) return null;
  const parts = match[2].split(' · ');
  const date = isoDate(parts[parts.length - 1]);
  if (parts.length < 3 || parts.length > 4 || !date) return null;
  return {
    question: question.join('\n').trim(),
    kind: KINDS[match[1] as keyof typeof KINDS],
    amount: parts[0],
    category: parts[1],
    description: parts.length === 4 ? parts[2] : null,
    date,
  };
}
