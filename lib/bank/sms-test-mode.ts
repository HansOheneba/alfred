import type { SupabaseSettings } from "@/lib/config";
import type { BankTextPreview } from "@/lib/bank/ingest";
import type { SmsScreen } from "@/lib/bank/sms-filter";
import { query } from "@/lib/supabase/connection";

/**
 * What test mode keeps about one forwarded text: the fields Alfred read, or
 * why it would have been dropped. Never the text itself.
 */
export type SmsTestReceipt =
  | {
      dropped: false;
      receivedAt: string;
      amount: string;
      currency: string;
      direction: "in" | "out";
      type: "payment" | "own_transfer" | "card_hold";
      status: "would_log" | "would_ask" | "pending";
      counterpartyHint: string;
      fee: string;
      transactionId: string | null;
    }
  | {
      dropped: true;
      receivedAt: string;
      /** credential and no_payment_phrase: the phone's filter. declined: a refused card payment. unread: live would ask the model. */
      reason: "credential" | "no_payment_phrase" | "declined" | "unread";
    };

/** How many receipts are kept per person; older ones are dropped. */
export const KEPT_RECEIPTS = 20;

export function testReceipt(screened: SmsScreen, preview: BankTextPreview | null, receivedAt: Date, currency: string): SmsTestReceipt {
  const at = receivedAt.toISOString();
  if (screened.kind === "dropped") return { dropped: true, receivedAt: at, reason: screened.reason };
  if (!preview?.read) return { dropped: true, receivedAt: at, reason: preview?.reason ?? "unread" };
  const { movement } = preview;
  return {
    dropped: false,
    receivedAt: at,
    amount: movement.amount,
    currency,
    direction: movement.direction,
    type: preview.type,
    status: preview.status,
    counterpartyHint: movement.counterparty.slice(0, 40),
    fee: movement.fee,
    transactionId: movement.externalId,
  };
}

export async function recordTestReceipt(settings: SupabaseSettings, ownerId: string, receipt: SmsTestReceipt): Promise<void> {
  await query(
    settings,
    `with added as (insert into public.sms_test_receipts (owner_id, receipt) values ($1::uuid, $2::jsonb) returning id)
     delete from public.sms_test_receipts where owner_id = $1::uuid and id not in (
       select id from added union all
       (select id from public.sms_test_receipts where owner_id = $1::uuid order by created_at desc, id limit ($3::int - 1)))`,
    [ownerId, JSON.stringify(receipt), KEPT_RECEIPTS],
  );
}

export async function latestTestReceipts(settings: SupabaseSettings, ownerId: string): Promise<SmsTestReceipt[]> {
  const rows = await query<{ receipt: SmsTestReceipt }>(
    settings,
    "select receipt from public.sms_test_receipts where owner_id = $1::uuid order by created_at desc, id limit $2",
    [ownerId, KEPT_RECEIPTS],
  );
  return rows.map((row) => row.receipt);
}

/** Turns test mode on or off. False when the person has no forwarding key yet. */
export async function setTestMode(settings: SupabaseSettings, ownerId: string, on: boolean): Promise<boolean> {
  const rows = await query<{ owner_id: string }>(settings, "update public.ingest_tokens set test_mode = $2 where owner_id = $1::uuid returning owner_id::text", [ownerId, on]);
  return rows.length > 0;
}

export async function testModeOn(settings: SupabaseSettings, ownerId: string): Promise<boolean> {
  const rows = await query<{ test_mode: boolean }>(settings, "select test_mode from public.ingest_tokens where owner_id = $1::uuid", [ownerId]);
  return rows[0]?.test_mode === true;
}
