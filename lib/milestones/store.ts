import type { SupabaseSettings } from "@/lib/config";
import type { ChatMessageRecord, MessageLog } from "@/lib/accounts/messages";
import { zonedYmd } from "@/lib/finance/dates";
import { logError } from "@/lib/log";
import { milestonesFor, noteForToday, type Milestones, type MilestoneNote } from "@/lib/milestones/progress";
import { query } from "@/lib/supabase/connection";

/** What earned the day: a log they confirmed, "Nothing to log", or "Looks right" on today's automatic payments. */
export type CheckinSource = "log" | "nothing" | "looks_right";

/** On unless they've switched it off in Reminders, or nothing is saved yet. */
export async function loadMilestonesOn(settings: SupabaseSettings, ownerId: string): Promise<boolean> {
  const rows = await query<{ milestones: boolean }>(settings, "select milestones from public.reminder_preferences where owner_id = $1::uuid", [ownerId]);
  return rows[0]?.milestones ?? true;
}

export async function saveMilestonesOn(settings: SupabaseSettings, ownerId: string, on: boolean): Promise<void> {
  await query(
    settings,
    `insert into public.reminder_preferences (owner_id, milestones) values ($1::uuid, $2)
     on conflict (owner_id) do update set milestones = excluded.milestones, updated_at = now()`,
    [ownerId, on],
  );
}

export async function loadCheckinDays(settings: SupabaseSettings, ownerId: string): Promise<string[]> {
  const rows = await query<{ day: string }>(
    settings,
    "select to_char(local_date, 'YYYY-MM-DD') as day from public.milestone_days where owner_id = $1::uuid order by local_date",
    [ownerId],
  );
  return rows.map((row) => row.day);
}

/** Their progress today, or null when they've switched Milestones off. */
export async function loadMilestones(settings: SupabaseSettings, ownerId: string, timezone: string, now: Date): Promise<Milestones | null> {
  const [on, days] = await Promise.all([loadMilestonesOn(settings, ownerId), loadCheckinDays(settings, ownerId)]);
  return on ? milestonesFor(days, zonedYmd(now, timezone)) : null;
}

/**
 * Stamps today for them. Only the first check-in of the day counts, so the
 * note comes back only then, and only while Milestones are on. Days are still
 * stamped while they're off, so turning them back on never starts from zero.
 */
export async function stampToday(
  settings: SupabaseSettings,
  ownerId: string,
  timezone: string,
  now: Date,
  source: CheckinSource,
): Promise<MilestoneNote | null> {
  const today = zonedYmd(now, timezone);
  const inserted = await query<{ local_date: string }>(
    settings,
    `insert into public.milestone_days (owner_id, local_date, source) values ($1::uuid, $2::date, $3)
     on conflict (owner_id, local_date) do nothing returning local_date`,
    [ownerId, today, source],
  );
  if (!inserted.length || !(await loadMilestonesOn(settings, ownerId))) return null;
  return noteForToday(milestonesFor(await loadCheckinDays(settings, ownerId), today));
}

/** Alfred's card for the day just stamped. One per day, so a retry never posts it twice. */
export async function postMilestone(log: MessageLog, ownerId: string, today: string, note: MilestoneNote): Promise<ChatMessageRecord> {
  return log.append({
    ownerId, role: "assistant", channel: "web", body: `${note.title}. ${note.sub}`,
    clientId: `milestone_${today.replace(/-/g, "")}`, intent: `milestone:${note.kind}`, milestone: note,
  });
}

/**
 * Stamps today and, when it's the first check-in of the day, puts the card in
 * chat. A failure here never stops the log or the answer it came with.
 */
export async function checkInToday(
  settings: SupabaseSettings,
  input: { ownerId: string; timezone: string; now: Date; source: CheckinSource; log?: MessageLog },
): Promise<void> {
  try {
    const note = await stampToday(settings, input.ownerId, input.timezone, input.now, input.source);
    if (note && input.log) await postMilestone(input.log, input.ownerId, zonedYmd(input.now, input.timezone), note);
  } catch (error) {
    logError("milestone_stamp", error);
  }
}

/** A payment logged for them today from their bank texts, for the Today sheet's "Looks right". */
export type LoggedForYou = { id: string; description: string; category: string; type: "income" | "expense"; amount: string; currency: string; time: string };

export async function loggedForYouToday(settings: SupabaseSettings, ownerId: string, timezone: string, now: Date): Promise<LoggedForYou[]> {
  const rows = await query<{ transaction_id: string; description: string; category: string; type: "income" | "expense"; amount: string; currency: string; created_at: Date }>(
    settings,
    `select transaction_id::text, description, category, type, amount::text, currency, created_at
     from public.transactions
     where user_id = $1 and status = 'active' and source_update_id like 'bank:%' and transaction_date = $2::date
     order by created_at desc limit 5`,
    [ownerId, zonedYmd(now, timezone)],
  );
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit" });
  return rows.map((row) => ({
    id: row.transaction_id, description: row.description, category: row.category, type: row.type,
    amount: row.amount, currency: row.currency, time: clock.format(new Date(row.created_at)),
  }));
}
