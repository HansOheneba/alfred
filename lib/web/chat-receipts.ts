import type { ChatMessageRecord } from "@/lib/accounts/messages";
import type { SupabaseSettings } from "@/lib/config";
import type { SaveReceipt } from "@/lib/finance/action-router";
import { query } from "@/lib/supabase/connection";

/**
 * A saved line is stored with its message, so on its own it never learns what happened to the payment
 * afterwards. When the conversation is read again, one look says which of those payments are still in
 * the books, and a line whose payment was undone or removed in Activity says so instead of "Saved".
 */
export const ACTIVE_RECEIPTS_SQL = `select transaction_id::text as transaction_id from public.transactions
  where transaction_id = any($2::uuid[]) and coalesce(owner_id::text, user_id) = $1::uuid::text and status = 'active'`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The payments the history's saved lines point at. A budget's line has no payment behind it, and an id that isn't a payment's is left alone. */
export function receiptPayments(history: readonly Pick<ChatMessageRecord, "receipts">[]): string[] {
  return [...new Set(history.flatMap((message) => (message.receipts ?? []).filter((receipt) => !receipt.budget && UUID.test(receipt.transactionId)).map((receipt) => receipt.transactionId)))];
}

/** Which of those payments are no longer there. Nothing is read when no line points at a payment. */
export async function goneReceiptPayments(settings: SupabaseSettings, ownerId: string, history: readonly Pick<ChatMessageRecord, "receipts">[]): Promise<Set<string>> {
  const ids = receiptPayments(history);
  if (!ids.length) return new Set();
  const rows = await query<{ transaction_id: string }>(settings, ACTIVE_RECEIPTS_SQL, [ownerId, ids]);
  const active = new Set(rows.map((row) => row.transaction_id.toLowerCase()));
  return new Set(ids.filter((id) => !active.has(id.toLowerCase())));
}

/**
 * A message's saved lines after that look. A payment that's gone drops off a line that still has
 * others; when every payment on it is gone the line stays, marked, so it can say it was taken back.
 */
export function settledReceipts(receipts: SaveReceipt[] | undefined, gone: ReadonlySet<string>): { receipts?: SaveReceipt[]; receiptsGone?: true } {
  if (!receipts?.length) return {};
  const isGone = (receipt: SaveReceipt) => !receipt.budget && gone.has(receipt.transactionId);
  if (!receipts.some(isGone)) return { receipts };
  const left = receipts.filter((receipt) => !isGone(receipt));
  return left.length ? { receipts: left } : { receipts, receiptsGone: true };
}
