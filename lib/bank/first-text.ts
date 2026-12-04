import type { SupabaseSettings } from "@/lib/config";
import { titleCase } from "@/lib/bank/ingest";
import type { SmsTestReceipt } from "@/lib/bank/sms-test-mode";
import { query } from "@/lib/supabase/connection";

type Read = { direction: "in" | "out"; amount: string; currency: string; payee: string };

/**
 * The first payment text that reached Alfred since the person's forwarding key
 * was made: logged for real, or only read because test mode was on.
 */
export type FirstText =
  | (Read & { mode: "live"; category: string | null; transactionId: string | null })
  | (Read & { mode: "test" });

type LiveRow = { direction: "in" | "out"; amount: string; currency: string; counterparty: string; transaction_id: string | null; category: string | null; created_at: Date };
type TestRow = { receipt: SmsTestReceipt; created_at: Date };

/** Live texts and test receipts both count from the moment the current key was made. */
export async function firstTextSinceKey(settings: SupabaseSettings, ownerId: string): Promise<FirstText | null> {
  const [live, test] = await Promise.all([
    query<LiveRow>(
      settings,
      `select m.direction, m.amount::text, m.currency, m.counterparty, m.transaction_id::text, x.category, m.created_at
         from public.bank_messages m
         join public.ingest_tokens t on t.owner_id = m.owner_id
         left join public.transactions x on x.owner_id = m.owner_id and x.transaction_id = m.transaction_id and x.status = 'active'
        where m.owner_id = $1::uuid and m.created_at >= t.created_at
        order by m.created_at, m.id limit 1`,
      [ownerId],
    ),
    query<TestRow>(
      settings,
      `select r.receipt, r.created_at
         from public.sms_test_receipts r
         join public.ingest_tokens t on t.owner_id = r.owner_id
        where r.owner_id = $1::uuid and r.created_at >= t.created_at and r.receipt->>'dropped' = 'false'
        order by r.created_at, r.id limit 1`,
      [ownerId],
    ),
  ]);
  const real = live[0];
  const tried = test[0];
  if (real && (!tried || real.created_at <= tried.created_at)) {
    return {
      mode: "live",
      direction: real.direction,
      amount: Number(real.amount).toFixed(2),
      currency: real.currency,
      payee: titleCase(real.counterparty),
      category: real.category,
      transactionId: real.transaction_id,
    };
  }
  if (tried && !tried.receipt.dropped) {
    const { receipt } = tried;
    return { mode: "test", direction: receipt.direction, amount: receipt.amount, currency: receipt.currency, payee: titleCase(receipt.counterpartyHint) };
  }
  return null;
}
