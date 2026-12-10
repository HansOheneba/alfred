import type { Kind } from './categories';
import { typedMinor } from './money';
import { paidWith, type ActivityRow, type LedgerRow } from './overview-view';

/** Removing is a soft delete, worded as Activity and chat on the web word it. */
export const REMOVE_NOTE = 'This removes it from your records and totals.';
export const removeQuestion = (what: string) => `Remove ${what}?`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Payments logged in Alfred have a transaction id; bank, accounting and transfer rows stay read-only. */
export const isEditable = (row: ActivityRow): row is LedgerRow => row.type !== 'transfer' && UUID.test(row.id);

/** The payment form's fields, as typed. */
export type PaymentDraft = { type: Kind; amount: string; description: string; category: string; date: string; paid: string };

/** What an edit changed, by field name, as PATCH /api/transactions takes it. */
export type PaymentChanges = Partial<Record<'transactionType' | 'amount' | 'description' | 'category' | 'date' | 'paymentMethod', string>>;

export const paymentStart = (row: LedgerRow): PaymentDraft => ({
  type: row.type,
  amount: (row.minor / 100).toFixed(2),
  description: row.description,
  category: row.category,
  date: row.date,
  paid: paidWith(row),
});

export function draftReady(draft: PaymentDraft): boolean {
  const minor = typedMinor(draft.amount);
  return Number.isFinite(minor) && minor > 0 && draft.description.trim() !== '' && draft.category !== '';
}

/** Only the fields that changed; a new kind always sends its category too. Null when nothing changed. */
export function paymentChanges(start: PaymentDraft, draft: PaymentDraft): PaymentChanges | null {
  const amount = draft.amount.replace(/,/g, '').trim();
  const changes: PaymentChanges = {};
  if (draft.type !== start.type) changes.transactionType = draft.type;
  if (typedMinor(amount) !== typedMinor(start.amount)) changes.amount = amount;
  if (draft.description.trim() !== start.description) changes.description = draft.description.trim();
  if (draft.category !== start.category || changes.transactionType) changes.category = draft.category;
  if (draft.date !== start.date) changes.date = draft.date;
  if (draft.paid !== start.paid) changes.paymentMethod = draft.paid;
  return Object.keys(changes).length ? changes : null;
}

/** The row as it reads after a saved edit, so the sheet shows it before the list reloads. */
export function editedRow(row: LedgerRow, changes: PaymentChanges): LedgerRow {
  const minor = typedMinor(changes.amount ?? row.amount);
  return {
    ...row,
    type: changes.transactionType === 'income' || changes.transactionType === 'expense' ? changes.transactionType : row.type,
    minor,
    amount: (minor / 100).toFixed(2),
    description: changes.description ?? row.description,
    category: changes.category ?? row.category,
    date: changes.date ?? row.date,
    paymentMethod: changes.paymentMethod ?? row.paymentMethod,
  };
}

const WAYS = ['MoMo', 'Cash', 'Bank', 'Card'];
const UNKNOWN_ACCOUNT = 'Account not known yet';

/** "Paid with" choices: the usual ways, then their own, then the payment's. */
export function paymentWays(methods: readonly string[], current?: string): string[] {
  return [...new Set([...WAYS, ...methods.filter((item) => item !== 'Manual / cash' && item !== UNKNOWN_ACCOUNT), ...(current ? [current] : [])])];
}
