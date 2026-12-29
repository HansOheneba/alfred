import { loadAutomatedLogging, showsLoggingBanner } from "@/lib/bank/automated-logging-store";
import { UNKNOWN_ACCOUNT } from "@/lib/bank/source-name";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { privateJSON } from "@/lib/notifications/http";
import { query } from "@/lib/supabase/connection";
import { fail, requireOwner } from "@/lib/web/api";

type LoggedPayment = { transaction_id: string; description: string; category: string; payment_method: string; type: "income" | "expense"; amount: string; currency: string; created_at: Date | string };

async function lastLoggedPayment(settings: SupabaseSettings, ownerId: string) {
  const [row] = await query<LoggedPayment>(
    settings,
    `select transaction_id::text, description, category, payment_method, type, amount::text, currency, created_at
     from public.transactions
     where user_id = $1 and status = 'active' and source_update_id like 'bank:%'
     order by created_at desc limit 1`,
    [ownerId],
  );
  if (!row) return null;
  const method = row.payment_method.trim();
  return { id: row.transaction_id, description: row.description, category: row.category, paymentMethod: method && method !== UNKNOWN_ACCOUNT ? method : null, type: row.type, amount: row.amount, currency: row.currency, loggedAt: new Date(row.created_at).toISOString() };
}

export async function GET(): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const settings = owner.settings.supabase;
  const ownerId = owner.profile.profileId;
  try {
    const [logging, lastPayment, banner] = await Promise.all([loadAutomatedLogging(settings, ownerId), lastLoggedPayment(settings, ownerId), showsLoggingBanner(settings, ownerId)]);
    return privateJSON({ ok: true, ownerId, logging, lastPayment, banner });
  } catch (error) {
    logError("automated_logging_read", error);
    return fail("Automated logging could not be loaded.", 500);
  }
}
