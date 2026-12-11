import type { SaveReceipt } from './thread';

/** How long a saved line offers Undo before it settles to "Saved". */
export const UNDO_MS = 8_000;

export type Send = (path: string, method: 'POST' | 'PATCH' | 'DELETE', body: object) => Promise<{ ok: boolean; status: number }>;

/** Takes back exactly what one saved line wrote: its payments, or its budget's old amount. */
export async function undoSave(receipts: SaveReceipt[], send: Send): Promise<boolean> {
  const last = receipts[receipts.length - 1];
  if (last?.budget) {
    const { previous, period } = last.budget;
    const done = previous === null ? await send('/api/budgets', 'DELETE', { budgetId: last.transactionId }) : await send('/api/budgets', 'POST', { category: last.category, amount: previous, period });
    return done.ok;
  }
  const results = await Promise.all(receipts.map(({ transactionId }) => send('/api/transactions', 'DELETE', { transactionId })));
  // A payment already removed in Activity is as undone as it gets.
  return results.every((result) => result.ok || result.status === 404);
}
