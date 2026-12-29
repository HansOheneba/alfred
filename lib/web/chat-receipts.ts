import type { ChatMessageRecord } from "@/lib/accounts/messages";
import type { SupabaseSettings } from "@/lib/config";
import type { SaveReceipt } from "@/lib/finance/action-router";
import { query } from "@/lib/supabase/connection";

export const ACTIVE_RECEIPTS_SQL = `select transaction_id::text as transaction_id from public.transactions
  where transaction_id = any($2::uuid[]) and coalesce(owner_id::text, user_id) = $1::uuid::text and status = 'active'`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function receiptPayments(history: readonly Pick<ChatMessageRecord, "receipts">[]): string[] {
  return [...new Set(history.flatMap((message) => (message.receipts ?? []).filter((receipt) => !receipt.budget && UUID.test(receipt.transactionId)).map((receipt) => receipt.transactionId)))];
}

export async function goneReceiptPayments(settings: SupabaseSettings, ownerId: string, history: readonly Pick<ChatMessageRecord, "receipts">[]): Promise<Set<string>> {
  const ids = receiptPayments(history);
  if (!ids.length) return new Set();
  const rows = await query<{ transaction_id: string }>(settings, ACTIVE_RECEIPTS_SQL, [ownerId, ids]);
  const active = new Set(rows.map((row) => row.transaction_id.toLowerCase()));
  return new Set(ids.filter((id) => !active.has(id.toLowerCase())));
}

export function settledReceipts(receipts: SaveReceipt[] | undefined, gone: ReadonlySet<string>): { receipts?: SaveReceipt[]; receiptsGone?: true } {
  if (!receipts?.length) return {};
  const isGone = (receipt: SaveReceipt) => !receipt.budget && gone.has(receipt.transactionId);
  if (!receipts.some(isGone)) return { receipts };
  const left = receipts.filter((receipt) => !isGone(receipt));
  return left.length ? { receipts: left } : { receipts, receiptsGone: true };
}
