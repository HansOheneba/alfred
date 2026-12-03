import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { sendCheckinPush, type PushConfiguration, type PushSubscriptionRecord } from "@/lib/notifications/push";
import type { ReminderStrength } from "@/lib/onboarding/answers";
import { fitMinute } from "@/lib/reminders/slot-range";
import { checkinText, dueCheckin, localMinute, slotClock, SLOT_NAMES, type CheckinChannel, type CheckinOwner, type DueCheckin } from "@/lib/reminders/checkins";
import type { ReminderKind } from "@/lib/reminders/due";
import { query } from "@/lib/supabase/connection";

type OwnerRow = {
  owner_id: string;
  preferred_name: string;
  timezone: string;
  reminder_strength: ReminderStrength;
  morning_enabled: boolean;
  commute_enabled: boolean;
  evening_enabled: boolean;
  morning_minute: number;
  commute_minute: number;
  evening_minute: number;
  chat_id: string | null;
  has_push: boolean;
};

export type CheckinSenders = {
  telegram?: ((chatId: number, text: string) => Promise<void>) | null;
  push?: { config: PushConfiguration; send?: typeof sendCheckinPush } | null;
};

const ownerFrom = (row: OwnerRow, senders: CheckinSenders): CheckinOwner => ({
  ownerId: row.owner_id,
  name: row.preferred_name.trim(),
  timezone: row.timezone,
  strength: row.reminder_strength,
  slots: [
    // A time saved outside its part of the day (an old 8:30 afternoon) goes out at the nearest time inside it.
    { slot: "morning", enabled: row.morning_enabled, minute: fitMinute("morning", row.morning_minute) },
    { slot: "commute", enabled: row.commute_enabled, minute: fitMinute("commute", row.commute_minute) },
    { slot: "evening", enabled: row.evening_enabled, minute: fitMinute("evening", row.evening_minute) },
  ],
  chatId: senders.telegram && row.chat_id ? Number(row.chat_id) : null,
  hasPush: Boolean(senders.push) && row.has_push,
});

const OWNER_SQL = `
  select p.id::text as owner_id, p.preferred_name, p.timezone, r.reminder_strength,
         r.morning_enabled, r.commute_enabled, r.evening_enabled, r.morning_minute, r.commute_minute, r.evening_minute,
         case when t.locked_at is not null then t.chat_id::text end as chat_id,
         exists (select 1 from public.push_subscriptions s
                 where s.owner_id = p.id and (s.expires_at is null or s.expires_at > $1::timestamptz)) as has_push
  from public.reminder_preferences r
  join public.profiles p on p.id = r.owner_id
  left join public.telegram_accounts t on t.owner_id = p.id
  where (r.morning_enabled or r.commute_enabled or r.evening_enabled)`;

/**
 * Whether a check-in is answered. Only what happens after its time counts:
 * they said there was nothing to log, logged something, or wrote to Alfred.
 */
export async function checkinAnswered(settings: SupabaseSettings, input: { ownerId: string; localDate: string; slot: ReminderKind; slotMinute: number; timezone: string }): Promise<boolean> {
  const rows = await query<{ answered: boolean }>(
    settings,
    `select exists (select 1 from public.checkin_nothing_logged where owner_id = $1::uuid and local_date = $2::date and slot = $5)
         or exists (select 1 from public.transactions where owner_id = $1::uuid and status = 'active'
                    and (created_at at time zone $3) >= ($2::date + make_interval(mins => $4::int)))
         or exists (select 1 from public.messages where owner_id = $1::uuid and role = 'user'
                    and (created_at at time zone $3) >= ($2::date + make_interval(mins => $4::int))) as answered`,
    [input.ownerId, input.localDate, input.timezone, input.slotMinute, input.slot],
  );
  return Boolean(rows[0]?.answered);
}

async function claim(settings: SupabaseSettings, due: DueCheckin, channel: CheckinChannel): Promise<string | null> {
  const rows = await query<{ id: string }>(
    settings,
    `insert into public.checkin_sends (owner_id, local_date, slot, round, channel)
     values ($1::uuid, $2::date, $3, $4, $5)
     on conflict (owner_id, local_date, slot, round, channel) do nothing
     returning id::text`,
    [due.ownerId, due.localDate, due.slot, due.round, channel],
  );
  return rows[0]?.id ?? null;
}

async function sendPush(settings: SupabaseSettings, ownerId: string, text: string, title: string, push: NonNullable<CheckinSenders["push"]>, now: Date, open: boolean): Promise<boolean> {
  const subscriptions = await query<{ id: string; subscription: PushSubscriptionRecord }>(
    settings,
    "select id::text, subscription from public.push_subscriptions where owner_id = $1::uuid and (expires_at is null or expires_at > $2::timestamptz)",
    [ownerId, now.toISOString()],
  );
  const send = push.send ?? sendCheckinPush;
  const results = await Promise.allSettled(subscriptions.map(async (item) => {
    const response = await send(item.subscription, push.config, text, undefined, title, open);
    // The device unsubscribed; stop sending to it.
    if (response.status === 404 || response.status === 410) {
      await query(settings, "delete from public.push_subscriptions where owner_id = $1::uuid and id = $2::uuid", [ownerId, item.id]);
    }
    return response.ok;
  }));
  return results.some((result) => result.status === "fulfilled" && result.value);
}

/**
 * Sends every check-in round that's due now. Safe to run as often as every
 * minute and from more than one scheduler: each send is claimed first.
 */
export async function deliverCheckins(input: { settings: SupabaseSettings; now: Date; senders: CheckinSenders; deadlineAt?: number }): Promise<{ sent: number }> {
  const { settings, now, senders } = input;
  const rows = await query<OwnerRow>(settings, OWNER_SQL, [now.toISOString()]);
  let sent = 0;
  for (const row of rows) {
    if (input.deadlineAt && Date.now() >= input.deadlineAt) break;
    const owner = ownerFrom(row, senders);
    const due = dueCheckin(owner, now);
    if (!due) continue;
    try {
      if (await checkinAnswered(settings, { ...due, timezone: owner.timezone })) continue;
      const text = checkinText(due.slot, due.round, owner.name);
      for (const channel of due.channels) {
        const claimed = await claim(settings, due, channel);
        if (!claimed) continue;
        let delivered = false;
        try {
          if (channel === "push" && senders.push) delivered = await sendPush(settings, owner.ownerId, text, SLOT_NAMES[due.slot], senders.push, now, owner.strength === "wont_let_go");
          if (channel === "telegram" && senders.telegram && owner.chatId !== null) { await senders.telegram(owner.chatId, text); delivered = true; }
        } catch (error) {
          logError(`checkin_${channel}`, error);
        }
        if (delivered) sent += 1;
        // Free the claim so the next run in this round's window tries again.
        else await query(settings, "delete from public.checkin_sends where id = $1::uuid", [claimed]);
      }
    } catch (error) {
      logError("checkin", error);
    }
  }
  return { sent };
}

export type PendingCheckin = { slot: ReminderKind; name: string; time: string; text: string; strength: ReminderStrength };

/**
 * The check-in someone hasn't answered yet today, for the app to show when it
 * opens. Only a check-in that has actually gone out counts.
 */
export async function pendingCheckin(settings: SupabaseSettings, ownerId: string, now: Date): Promise<PendingCheckin | null> {
  const rows = await query<OwnerRow>(settings, `${OWNER_SQL} and p.id = $2::uuid`, [now.toISOString(), ownerId]);
  const row = rows[0];
  if (!row) return null;
  let local: { date: string; minute: number };
  try { local = localMinute(now, row.timezone); } catch { return null; }
  const sent = await query<{ slot: ReminderKind }>(
    settings,
    "select distinct slot from public.checkin_sends where owner_id = $1::uuid and local_date = $2::date",
    [ownerId, local.date],
  );
  const owner = ownerFrom(row, { telegram: null, push: null });
  const latest = owner.slots
    .filter((slot) => slot.enabled && slot.minute <= local.minute && sent.some((item) => item.slot === slot.slot))
    .sort((a, b) => b.minute - a.minute)[0];
  if (!latest) return null;
  if (await checkinAnswered(settings, { ownerId, localDate: local.date, slot: latest.slot, slotMinute: latest.minute, timezone: row.timezone })) return null;
  return { slot: latest.slot, name: SLOT_NAMES[latest.slot], time: slotClock(latest.minute), text: checkinText(latest.slot, 0, owner.name), strength: owner.strength };
}

async function ownerToday(settings: SupabaseSettings, ownerId: string, now: Date): Promise<{ owner: CheckinOwner; date: string; minute: number }> {
  const rows = await query<OwnerRow>(settings, `${OWNER_SQL} and p.id = $2::uuid`, [now.toISOString(), ownerId]);
  const row = rows[0];
  if (!row) throw new Error("Your profile is not ready yet.");
  const { date, minute } = localMinute(now, row.timezone);
  return { owner: ownerFrom(row, { telegram: null, push: null }), date, minute };
}

/** Check-ins still to come today, earliest first. */
const laterToday = (owner: CheckinOwner, minute: number): ReminderKind[] =>
  owner.slots.filter((slot) => slot.enabled && slot.minute > minute).sort((a, b) => a.minute - b.minute).map((slot) => slot.slot);

/**
 * "Nothing to log": answers the latest check-in that's due. Later check-ins
 * today still come; they're returned so Alfred can ask about them.
 */
export async function nothingToLog(settings: SupabaseSettings, ownerId: string, now: Date): Promise<{ date: string; slot: ReminderKind | null; later: ReminderKind[] }> {
  const { owner, date, minute } = await ownerToday(settings, ownerId, now);
  const later = laterToday(owner, minute);
  const latest = owner.slots
    .filter((slot) => slot.enabled && slot.minute <= minute)
    .sort((a, b) => b.minute - a.minute)[0];
  if (!latest) return { date, slot: null, later };
  await query(
    settings,
    "insert into public.checkin_nothing_logged (owner_id, local_date, slot) values ($1::uuid, $2::date, $3) on conflict (owner_id, local_date, slot) do nothing",
    [ownerId, date, latest.slot],
  );
  return { date, slot: latest.slot, later };
}

/**
 * "No, skip today": the rest of today's check-ins count as answered, so none
 * of them go out. Tomorrow's come as usual. Returns the ones skipped.
 */
export async function skipRestOfToday(settings: SupabaseSettings, ownerId: string, now: Date): Promise<{ date: string; later: ReminderKind[] }> {
  const { owner, date, minute } = await ownerToday(settings, ownerId, now);
  const later = laterToday(owner, minute);
  if (later.length) {
    await query(
      settings,
      `insert into public.checkin_nothing_logged (owner_id, local_date, slot)
       select $1::uuid, $2::date, slot from unnest($3::text[]) as slot
       on conflict (owner_id, local_date, slot) do nothing`,
      [ownerId, date, later],
    );
  }
  return { date, later };
}

/** Today's check-ins still to come, for "Yes, keep them". */
export async function checkinsLaterToday(settings: SupabaseSettings, ownerId: string, now: Date): Promise<{ date: string; later: ReminderKind[] }> {
  const { owner, date, minute } = await ownerToday(settings, ownerId, now);
  return { date, later: laterToday(owner, minute) };
}

/** For tests: how a saved row becomes the times Alfred sends at. */
export function checkinOwnerForTest(minutes: { morning_minute: number; commute_minute: number; evening_minute: number }): CheckinOwner {
  return ownerFrom({ owner_id: "x", preferred_name: "", timezone: "Africa/Accra", reminder_strength: "persistent", morning_enabled: true, commute_enabled: true, evening_enabled: true, chat_id: null, has_push: false, ...minutes } as OwnerRow, {});
}
