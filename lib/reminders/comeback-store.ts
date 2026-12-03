import type { SupabaseSettings } from "@/lib/config";
import { addDays } from "@/lib/finance/dates";
import { toMinor } from "@/lib/finance/money";
import { AROUND_MINUTES, codeMoney, ladderFor, likelySpends, quietDays, usualSpendDate, USUAL_LOOKBACK_DAYS, type CheckinPlan, type Ladder, type LikelySpend, type UsualSpend } from "@/lib/reminders/comeback";
import { fitMinute } from "@/lib/reminders/slot-range";
import { query } from "@/lib/supabase/connection";

/**
 * Local days they did something: logged anything, wrote to Alfred, or answered
 * a check-in (including "Nothing today"). $1 owner, $2 timezone.
 */
const ACTIVE_DAYS = `
  select (created_at at time zone $2)::date as day from public.transactions where owner_id = $1::uuid and status = 'active'
  union select local_date from public.checkin_nothing_logged where owner_id = $1::uuid
  union select (created_at at time zone $2)::date from public.messages where owner_id = $1::uuid and role = 'user'`;

/** "Days checked in": every day they did something, not a streak. */
export async function daysCheckedIn(settings: SupabaseSettings, ownerId: string, timezone: string): Promise<number> {
  const rows = await query<{ days: number }>(settings, `select count(*)::int as days from (${ACTIVE_DAYS}) active`, [ownerId, timezone]);
  return Number(rows[0]?.days ?? 0);
}

/**
 * Their last active local day. "Keep checking in" counts, and so does the day
 * the account was made, so someone new isn't treated as long gone.
 */
export async function lastActiveDay(settings: SupabaseSettings, ownerId: string, timezone: string): Promise<string> {
  const rows = await query<{ day: string }>(
    settings,
    `select greatest(
       (select max(day) from (${ACTIVE_DAYS}) active),
       (select (p.created_at at time zone $2)::date from public.profiles p where p.id = $1::uuid),
       (select (r.checkins_resumed_at at time zone $2)::date from public.reminder_preferences r where r.owner_id = $1::uuid)
     )::text as day`,
    [ownerId, timezone],
  );
  return rows[0]?.day ?? "1970-01-01";
}

/** Their biggest spend on one day, never Savings or Investment. */
export async function spendOn(settings: SupabaseSettings, ownerId: string, date: string): Promise<UsualSpend | null> {
  const rows = await query<{ description: string; amount: string; currency: string }>(
    settings,
    `select description, amount::text, currency from public.transactions
     where owner_id = $1::uuid and status = 'active' and type = 'expense' and transaction_date = $2::date
       and category not in ('Savings', 'Investment') and btrim(description) <> ''
     order by amount desc, created_at desc limit 1`,
    [ownerId, date],
  );
  const row = rows[0];
  return row ? { description: row.description.trim(), minor: toMinor(row.amount), currency: row.currency } : null;
}

/** Where they are on the ladder today. */
export async function ladderToday(settings: SupabaseSettings, ownerId: string, timezone: string, today: string): Promise<{ ladder: Ladder; days: number }> {
  const days = quietDays(today, await lastActiveDay(settings, ownerId, timezone));
  // Day 4 is a plain check-in when day 3 had no spend to bring up and gave the tip already.
  const usualOnDay3 = days === 4 ? (await spendOn(settings, ownerId, usualSpendDate(addDays(today, -1)))) !== null : true;
  return { ladder: ladderFor(days, usualOnDay3), days };
}

/** "Usually around now": their own spends logged near this check-in's time. */
export async function likelySpendsFor(settings: SupabaseSettings, input: { ownerId: string; timezone: string; currency: string; slotMinute: number; today: string }): Promise<LikelySpend[]> {
  const rows = await query<{ description: string; amount: string; currency: string; category: string; type: string; minute: number; day: string }>(
    settings,
    `select description, amount::text, currency, category, type,
            (extract(hour from created_at at time zone $2) * 60 + extract(minute from created_at at time zone $2))::int as minute,
            transaction_date::text as day
     from public.transactions
     where owner_id = $1::uuid and status = 'active' and type = 'expense'
       and category not in ('Savings', 'Investment')
       and transaction_date > $3::date - $4::int and transaction_date <= $3::date
       and abs((extract(hour from created_at at time zone $2) * 60 + extract(minute from created_at at time zone $2)) - $5::int) <= $6::int`,
    [input.ownerId, input.timezone, input.today, USUAL_LOOKBACK_DAYS, input.slotMinute, AROUND_MINUTES],
  );
  return likelySpends(
    rows.map((row) => ({ description: row.description, minor: toMinor(row.amount), currency: row.currency, category: row.category, type: row.type, minute: Number(row.minute), date: row.day })),
    input.slotMinute,
    input.currency,
  );
}

/** Today's spending in their own currency, or null when there's none yet. */
export async function spentToday(settings: SupabaseSettings, ownerId: string, currency: string, today: string): Promise<string | null> {
  const rows = await query<{ total: string | null }>(
    settings,
    `select sum(amount)::text as total from public.transactions
     where owner_id = $1::uuid and status = 'active' and type = 'expense' and currency = $2
       and category not in ('Savings', 'Investment') and transaction_date = $3::date`,
    [ownerId, currency, today],
  );
  const total = rows[0]?.total;
  return total ? codeMoney(toMinor(Number(total).toFixed(2)), currency) : null;
}

type PlanRow = { reminder_strength: CheckinPlan["strength"]; morning_enabled: boolean; commute_enabled: boolean; evening_enabled: boolean; morning_minute: number; commute_minute: number; evening_minute: number };

export async function loadCheckinPlan(settings: SupabaseSettings, ownerId: string): Promise<CheckinPlan | null> {
  const rows = await query<PlanRow>(
    settings,
    "select reminder_strength, morning_enabled, commute_enabled, evening_enabled, morning_minute, commute_minute, evening_minute from public.reminder_preferences where owner_id = $1::uuid",
    [ownerId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    strength: row.reminder_strength,
    slots: [
      { slot: "morning", enabled: row.morning_enabled, minute: fitMinute("morning", row.morning_minute) },
      { slot: "commute", enabled: row.commute_enabled, minute: fitMinute("commute", row.commute_minute) },
      { slot: "evening", enabled: row.evening_enabled, minute: fitMinute("evening", row.evening_minute) },
    ],
  };
}

export async function saveCheckinPlan(settings: SupabaseSettings, ownerId: string, plan: CheckinPlan): Promise<void> {
  const on = (slot: string) => plan.slots.some((item) => item.slot === slot && item.enabled);
  await query(
    settings,
    `update public.reminder_preferences
     set reminder_strength = $2, morning_enabled = $3, commute_enabled = $4, evening_enabled = $5, updated_at = now()
     where owner_id = $1::uuid`,
    [ownerId, plan.strength, on("morning"), on("commute"), on("evening")],
  );
}

/** "Keep checking in": they're back, so the ladder starts over and check-ins come as usual. */
export async function resumeCheckins(settings: SupabaseSettings, ownerId: string, now: Date): Promise<void> {
  await query(settings, "update public.reminder_preferences set checkins_resumed_at = $2::timestamptz, updated_at = now() where owner_id = $1::uuid", [ownerId, now.toISOString()]);
}
