import { money, signed } from './money';
import type { LedgerRow, Overview } from './overview-view';

export type FirstStep = { key: 'record' | 'budget'; title: string; text: string; done: boolean };

const SETTLED_DAYS = 3;

/** Null once both steps are done, or after 3 days of payments: someone who chose no budget still gets their Dashboard. */
export function firstSteps({ hasPayments, budgets, tracked, dayTotals }: Pick<Overview, 'hasPayments' | 'budgets' | 'tracked' | 'dayTotals'>): FirstStep[] | null {
  const steps: FirstStep[] = [
    { key: 'record', title: 'Record a transaction', text: 'Tell Alfred what you spent or earned.', done: hasPayments },
    { key: 'budget', title: 'Set a budget', text: 'Pick a category and a monthly limit.', done: budgets.length + tracked.length > 0 },
  ];
  return steps.every((step) => step.done) || dayTotals.length >= SETTLED_DAYS ? null : steps;
}

export const paymentAmount = ({ type, minor, currency }: Pick<LedgerRow, 'type' | 'minor' | 'currency'>) =>
  type === 'income' ? signed('+', money(minor, currency)) : money(minor, currency);
