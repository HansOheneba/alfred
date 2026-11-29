import { createHash } from "node:crypto";
import type { SupabaseSettings } from "@/lib/config";
import { formatMinor, toMinor } from "@/lib/finance/money";
import { logError } from "@/lib/log";
import { sendBudgetAlertPush, type PushSubscriptionRecord } from "@/lib/notifications/push";
import type { CheckinSenders } from "@/lib/reminders/checkin-delivery";
import { localMinute, type CheckinChannel } from "@/lib/reminders/checkins";
import { query } from "@/lib/supabase/connection";

export type BudgetAlertKind = "nearly" | "over";

/** Nearly used up at 80% of the budget. */
export const NEARLY_SHARE = 0.8;
/** Alerts wait for the morning instead of buzzing at night (local time). */
export const ALERT_FIRST_MINUTE = 8 * 60;
export const ALERT_LAST_MINUTE = 22 * 60;

/** The alert a budget is due, if any: over beats nearly, and each goes out once. */
export function budgetAlertKind(spentMinor: number, budgetMinor: number, sent: readonly BudgetAlertKind[]): BudgetAlertKind | null {
  if (budgetMinor <= 0) return null;
  if (spentMinor > budgetMinor) return sent.includes("over") ? null : "over";
  if (spentMinor >= Math.ceil(budgetMinor * NEARLY_SHARE)) return sent.includes("nearly") || sent.includes("over") ? null : "nearly";
  return null;
}

/** Plain words, no advice: what's spent and what's left or over. */
export function budgetAlertText(kind: BudgetAlertKind, input: { category: string; spentMinor: number; budgetMinor: number; currency: string }): string {
  const category = input.category.trim().slice(0, 40);
  if (kind === "over") return `You've gone over your ${category} budget this month by ${formatMinor(input.spentMinor - input.budgetMinor, input.currency)}.`;
  const share = Math.min(99, Math.floor((input.spentMinor / input.budgetMinor) * 100));
  return `You've used ${share}% of your ${category} budget this month. ${formatMinor(input.budgetMinor - input.spentMinor, input.currency)} left.`;
}

type AlertRow = {
  owner_id: string;
  budget_id: string;
  category: string;
  currency: string;
  amount: string;
  spent: string;
  timezone: string;
  /** What's gone out already, as kind:channel. */
  sent: string[] | null;
  chat_id: string | null;
  has_push: boolean;
};

/**
 * This month's budgets for people who have alerts on, with what's been spent
 * since each budget was made (a budget made on the 15th counts from the 15th).
 */
const ALERT_SQL = `
  with b as (
    select bu.owner_id, bu.budget_id, bu.period, bu.category, bu.currency, bu.amount, p.timezone,
           greatest((bu.period || '-01')::date, (bu.created_at at time zone p.timezone)::date) as starts
    from public.budgets bu
    join public.profiles p on p.id = bu.owner_id
    left join public.reminder_preferences r on r.owner_id = bu.owner_id
    where coalesce(r.budget_alerts, true) and bu.amount > 0
      and bu.period = to_char($1::timestamptz at time zone p.timezone, 'YYYY-MM')
  )
  select b.owner_id::text, b.budget_id, b.category, b.currency, b.amount::text, b.timezone,
         coalesce((select sum(t.amount) from public.transactions t
                   where t.owner_id = b.owner_id and t.status = 'active' and t.type = 'expense'
                     and t.category = b.category and t.currency = b.currency
                     and t.transaction_date >= b.starts
                     and t.transaction_date < ((b.period || '-01')::date + interval '1 month')), 0)::text as spent,
         (select array_agg(s.kind || ':' || s.channel) from public.budget_alert_sends s where s.budget_id = b.budget_id) as sent,
         case when tg.locked_at is not null then tg.chat_id::text end as chat_id,
         exists (select 1 from public.push_subscriptions ps
                 where ps.owner_id = b.owner_id and (ps.expires_at is null or ps.expires_at > $1::timestamptz)) as has_push
  from b
  left join public.telegram_accounts tg on tg.owner_id = b.owner_id`;

async function claim(settings: SupabaseSettings, row: AlertRow, kind: BudgetAlertKind, channel: CheckinChannel): Promise<string | null> {
  const rows = await query<{ id: string }>(
    settings,
    `insert into public.budget_alert_sends (owner_id, budget_id, kind, channel)
     values ($1::uuid, $2, $3, $4)
     on conflict (budget_id, kind, channel) do nothing
     returning id::text`,
    [row.owner_id, row.budget_id, kind, channel],
  );
  return rows[0]?.id ?? null;
}

async function sendPush(settings: SupabaseSettings, row: AlertRow, text: string, push: NonNullable<CheckinSenders["push"]>, now: Date, send = sendBudgetAlertPush): Promise<boolean> {
  const subscriptions = await query<{ id: string; subscription: PushSubscriptionRecord }>(
    settings,
    "select id::text, subscription from public.push_subscriptions where owner_id = $1::uuid and (expires_at is null or expires_at > $2::timestamptz)",
    [row.owner_id, now.toISOString()],
  );
  // The device groups a budget's alerts together without seeing the budget's id.
  const tag = createHash("sha256").update(row.budget_id).digest("hex").slice(0, 16);
  const results = await Promise.allSettled(subscriptions.map(async (item) => {
    const response = await send(item.subscription, push.config, text, tag);
    if (response.status === 404 || response.status === 410) {
      await query(settings, "delete from public.push_subscriptions where owner_id = $1::uuid and id = $2::uuid", [row.owner_id, item.id]);
    }
    return response.ok;
  }));
  return results.some((result) => result.status === "fulfilled" && result.value);
}

export type BudgetAlertSenders = CheckinSenders & { pushAlert?: typeof sendBudgetAlertPush };

/**
 * Sends the budget alerts that are due: once when a budget is nearly used up
 * and once when it goes over. Safe to run every minute from more than one
 * scheduler, since each send is claimed first.
 */
export async function deliverBudgetAlerts(input: { settings: SupabaseSettings; now: Date; senders: BudgetAlertSenders; deadlineAt?: number }): Promise<{ sent: number }> {
  const { settings, now, senders } = input;
  if (!senders.push && !senders.telegram) return { sent: 0 };
  const rows = await query<AlertRow>(settings, ALERT_SQL, [now.toISOString()]);
  let sent = 0;
  for (const row of rows) {
    if (input.deadlineAt && Date.now() >= input.deadlineAt) break;
    try {
      const { minute } = localMinute(now, row.timezone);
      if (minute < ALERT_FIRST_MINUTE || minute >= ALERT_LAST_MINUTE) continue;
      const spentMinor = toMinor(row.spent), budgetMinor = toMinor(row.amount);
      const channels: CheckinChannel[] = [];
      if (senders.push && row.has_push) channels.push("push");
      if (senders.telegram && row.chat_id) channels.push("telegram");
      for (const channel of channels) {
        // Each channel keeps its own record, so one that failed still gets it next run.
        const sentHere = (row.sent ?? []).flatMap((item) => item.endsWith(`:${channel}`) ? [item.split(":")[0] as BudgetAlertKind] : []);
        const kind = budgetAlertKind(spentMinor, budgetMinor, sentHere);
        if (!kind) continue;
        const text = budgetAlertText(kind, { category: row.category, spentMinor, budgetMinor, currency: row.currency });
        const claimed = await claim(settings, row, kind, channel);
        if (!claimed) continue;
        let delivered = false;
        try {
          if (channel === "push" && senders.push) delivered = await sendPush(settings, row, text, senders.push, now, senders.pushAlert);
          if (channel === "telegram" && senders.telegram && row.chat_id) { await senders.telegram(Number(row.chat_id), text); delivered = true; }
        } catch (error) {
          logError(`budget_alert_${channel}`, error);
        }
        if (delivered) {
          sent += 1;
          // Gone straight past nearly: that one never needs to come later.
          if (kind === "over") await claim(settings, row, "nearly", channel);
        } else await query(settings, "delete from public.budget_alert_sends where id = $1::uuid", [claimed]);
      }
    } catch (error) {
      logError("budget_alert", error);
    }
  }
  return { sent };
}

/** On unless they've switched it off, or nothing is saved yet. */
export async function loadBudgetAlerts(settings: SupabaseSettings, ownerId: string): Promise<boolean> {
  const rows = await query<{ budget_alerts: boolean }>(settings, "select budget_alerts from public.reminder_preferences where owner_id = $1::uuid", [ownerId]);
  return rows[0]?.budget_alerts ?? true;
}

export async function saveBudgetAlerts(settings: SupabaseSettings, ownerId: string, on: boolean): Promise<void> {
  await query(
    settings,
    `insert into public.reminder_preferences (owner_id, budget_alerts) values ($1::uuid, $2)
     on conflict (owner_id) do update set budget_alerts = excluded.budget_alerts, updated_at = now()`,
    [ownerId, on],
  );
}
