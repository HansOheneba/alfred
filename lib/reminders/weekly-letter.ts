import type { MessageLog } from "@/lib/accounts/messages";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import type { SupabaseSettings } from "@/lib/config";
import { nextOccurrence, type BillCadence } from "@/lib/finance/bills";
import { addDays } from "@/lib/finance/dates";
import { toMinor } from "@/lib/finance/money";
import { logError } from "@/lib/log";
import { sendPush, type CheckinSenders } from "@/lib/reminders/checkin-delivery";
import { localMinute } from "@/lib/reminders/checkins";
import { LETTER_MINUTE, QUIET_HOURS, letterPushText, letterPushes, weekdayOf, weeklyLetter, type WeekFacts, type WeeklyLetter } from "@/lib/reminders/comeback";
import { daysCheckedIn, ladderToday } from "@/lib/reminders/comeback-store";
import { query } from "@/lib/supabase/connection";

type LetterOwner = { owner_id: string; timezone: string; currency: string; has_push: boolean };

/** Everyone who has check-ins set up gets the letter, check-ins on or off. */
const OWNERS_SQL = `
  select p.id::text as owner_id, p.timezone, p.currency,
         exists (select 1 from public.push_subscriptions s
                 where s.owner_id = p.id and (s.expires_at is null or s.expires_at > $1::timestamptz)) as has_push
  from public.reminder_preferences r
  join public.profiles p on p.id = r.owner_id`;

/** What the letter reports for the week ending this Sunday. */
export async function weekFacts(settings: SupabaseSettings, owner: { ownerId: string; timezone: string; currency: string }, sunday: string): Promise<WeekFacts> {
  const monday = addDays(sunday, -6);
  const [logged, budgets, bills, days] = await Promise.all([
    query<{ logged: number }>(
      settings,
      `select count(*)::int as logged from public.transactions
       where owner_id = $1::uuid and status = 'active' and (created_at at time zone $2)::date between $3::date and $4::date`,
      [owner.ownerId, owner.timezone, monday, sunday],
    ),
    // Like budget alerts: each budget counts spending from the day it was made in its month.
    query<{ budgets: number; budgeted: string | null; spent: string | null }>(
      settings,
      `with b as (
         select bu.category, bu.amount,
                greatest((bu.period || '-01')::date, (bu.created_at at time zone $2)::date) as starts,
                (bu.period || '-01')::date + interval '1 month' as ends
         from public.budgets bu
         where bu.owner_id = $1::uuid and bu.amount > 0 and bu.currency = $3 and bu.period = to_char($4::date, 'YYYY-MM')
       )
       select count(*)::int as budgets, sum(b.amount)::text as budgeted,
              sum(coalesce((select sum(t.amount) from public.transactions t
                            where t.owner_id = $1::uuid and t.status = 'active' and t.type = 'expense'
                              and t.category = b.category and t.currency = $3
                              and t.transaction_date >= b.starts and t.transaction_date < b.ends), 0))::text as spent
       from b`,
      [owner.ownerId, owner.timezone, owner.currency, sunday],
    ),
    query<{ name: string; next_date: string; amount: string | null; currency: string; cadence: BillCadence }>(
      settings,
      "select name, next_date::text, amount::text, currency, cadence from public.bills where owner_id = $1::uuid and active",
      [owner.ownerId],
    ),
    daysCheckedIn(settings, owner.ownerId, owner.timezone),
  ]);
  const tomorrow = addDays(sunday, 1);
  const comingUp = bills
    .map((bill) => ({ bill, date: nextOccurrence({ active: true, nextDate: bill.next_date.slice(0, 10), cadence: bill.cadence }, tomorrow) }))
    .filter((item): item is { bill: typeof item.bill; date: string } => item.date !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.bill.name.localeCompare(b.bill.name))[0];
  const budget = budgets[0];
  return {
    sunday,
    currency: owner.currency,
    logged: Number(logged[0]?.logged ?? 0),
    daysCheckedIn: days,
    leftMinor: budget && Number(budget.budgets) > 0 ? toMinor(Number(budget.budgeted ?? 0).toFixed(2)) - toMinor(Number(budget.spent ?? 0).toFixed(2)) : null,
    comingUp: comingUp ? { name: comingUp.bill.name, minor: comingUp.bill.amount ? toMinor(Number(comingUp.bill.amount).toFixed(2)) : null, currency: comingUp.bill.currency, date: comingUp.date } : null,
  };
}

/** Puts the letter in the chat. Each message has its own id for the week, so posting twice never repeats it. */
export async function postWeeklyLetter(log: MessageLog, ownerId: string, sunday: string, letter: WeeklyLetter): Promise<void> {
  const clientId = `weekly_${sunday.replace(/-/g, "")}`;
  await log.append({ ownerId, role: "assistant", channel: "web", body: letter.intro, clientId, intent: "weekly:letter", weekly: { card: letter.card } });
  if (letter.followUp) {
    await log.append({ ownerId, role: "assistant", channel: "web", body: letter.followUp, clientId: `${clientId}_fresh`, intent: "weekly:fresh", weekly: { fresh: true } });
  }
}

async function claim(settings: SupabaseSettings, ownerId: string, sunday: string, channel: "chat" | "push"): Promise<string | null> {
  const rows = await query<{ id: string }>(
    settings,
    `insert into public.checkin_sends (owner_id, local_date, slot, round, channel) values ($1::uuid, $2::date, 'weekly', 0, $3)
     on conflict (owner_id, local_date, slot, round, channel) do nothing returning id::text`,
    [ownerId, sunday, channel],
  );
  return rows[0]?.id ?? null;
}

const release = (settings: SupabaseSettings, id: string) => query(settings, "delete from public.checkin_sends where id = $1::uuid", [id]);

async function ladderPushedToday(settings: SupabaseSettings, ownerId: string, today: string): Promise<boolean> {
  const rows = await query<{ sent: boolean }>(
    settings,
    "select exists (select 1 from public.checkin_sends where owner_id = $1::uuid and local_date = $2::date and slot <> 'weekly' and channel = 'push') as sent",
    [ownerId, today],
  );
  return Boolean(rows[0]?.sent);
}

/**
 * Sunday from 7 PM local, until quiet hours: the week's letter in the chat and
 * one push. Safe to run every minute from more than one scheduler: the message
 * and the push are each claimed once per Sunday, and a failed one is freed for
 * the next run to try again.
 */
export async function deliverWeeklyLetters(input: { settings: SupabaseSettings; now: Date; senders: CheckinSenders; log?: MessageLog; deadlineAt?: number }): Promise<{ sent: number }> {
  const { settings, now, senders } = input;
  const log = input.log ?? createSupabaseMessageLog(settings);
  const owners = await query<LetterOwner>(settings, OWNERS_SQL, [now.toISOString()]);
  let sent = 0;
  for (const owner of owners) {
    if (input.deadlineAt && Date.now() >= input.deadlineAt) break;
    let local: { date: string; minute: number };
    try { local = localMinute(now, owner.timezone); } catch { continue; }
    if (weekdayOf(local.date) !== "Sunday" || local.minute < LETTER_MINUTE || local.minute >= QUIET_HOURS.from) continue;
    try {
      let letter: WeeklyLetter | null = null;
      const letterFor = async () => letter ??= weeklyLetter(await weekFacts(settings, { ownerId: owner.owner_id, timezone: owner.timezone, currency: owner.currency }, local.date));
      const posting = await claim(settings, owner.owner_id, local.date, "chat");
      if (posting) {
        try {
          await postWeeklyLetter(log, owner.owner_id, local.date, await letterFor());
        } catch (error) {
          await release(settings, posting);
          throw error;
        }
      }
      if (!senders.push || !owner.has_push) continue;
      const { ladder } = await ladderToday(settings, owner.owner_id, owner.timezone, local.date);
      if (!letterPushes(ladder, await ladderPushedToday(settings, owner.owner_id, local.date))) continue;
      const pushing = await claim(settings, owner.owner_id, local.date, "push");
      if (!pushing) continue;
      let delivered = false;
      try {
        delivered = await sendPush(settings, owner.owner_id, letterPushText(await letterFor()), "Your week", senders.push, now, false, { actions: [], letter: true });
      } catch (error) {
        logError("weekly_letter_push", error);
      }
      if (delivered) sent += 1;
      else await release(settings, pushing);
    } catch (error) {
      logError("weekly_letter", error);
    }
  }
  return { sent };
}
