import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { apnsConfiguration, type AppPhone } from "@/lib/notifications/apns";
import { unread } from "@/lib/notifications/messages";
import { sendBadgePush } from "@/lib/notifications/push";
import { query } from "@/lib/supabase/connection";

type BadgeRow = { id: string; owner_id: string; text: string; phones: { id: string; subscription: AppPhone }[] };

/** People with message notifications on already hear about the badge that way. The minute's wait lets an open chat mark it read. */
const badgesSql = () => `
  select m.id::text, m.owner_id::text, m.meta->'milestone'->>'sub' as text,
         jsonb_agg(jsonb_build_object('id', s.id, 'subscription', s.subscription)) as phones
  from public.messages m
  join public.push_subscriptions s on s.owner_id = m.owner_id and jsonb_exists(s.subscription, 'apns') and s.created_at <= m.created_at
  left join public.reminder_preferences p on p.owner_id = m.owner_id
  left join public.chat_message_notification_preferences c on c.owner_id = m.owner_id
  left join public.chat_message_read_state r on r.owner_id = m.owner_id
  where m.role = 'assistant' and m.intent = 'milestone:goal' and m.meta->'milestone'->>'badge' is not null
    and m.created_at between $1::timestamptz - interval '6 hours' and $1::timestamptz - interval '1 minute'
    and coalesce(p.milestones, true) and not coalesce(c.message_push, false) and ${unread}
    and not exists (select 1 from public.badge_sends b where b.message_id = m.id)
    and not exists (select 1 from public.chat_message_notification_deliveries d where d.owner_id = m.owner_id and d.message_id = m.id and d.status in ('attempted', 'accepted', 'unconfirmed'))
  group by m.id, m.owner_id, m.meta
  order by m.created_at limit 50`;

export async function deliverBadgeNews(input: { settings: SupabaseSettings; now: Date; deadlineAt?: number; send?: typeof sendBadgePush }): Promise<{ sent: number }> {
  if (process.env.ALFRED_PUSH_DELIVERY_ENABLED !== "true" || !apnsConfiguration()) return { sent: 0 };
  const { settings, now, send = sendBadgePush } = input;
  let sent = 0;
  for (const row of await query<BadgeRow>(settings, badgesSql(), [now.toISOString()])) {
    if (input.deadlineAt && Date.now() >= input.deadlineAt) break;
    const claimed = await query(settings, "insert into public.badge_sends (message_id, owner_id) values ($1::uuid, $2::uuid) on conflict (message_id) do nothing returning message_id", [row.id, row.owner_id]);
    if (!claimed.length) continue;
    const results = await Promise.all(row.phones.map(async (phone) => {
      try {
        const response = await send(phone.subscription, row.id, row.text);
        if (response.status === 410) await query(settings, "delete from public.push_subscriptions where owner_id = $1::uuid and id = $2::uuid", [row.owner_id, phone.id]);
        return response.ok;
      } catch (error) {
        logError("badge_push", error);
        return false;
      }
    }));
    if (results.includes(true)) sent += 1;
    else await query(settings, "delete from public.badge_sends where message_id = $1::uuid and owner_id = $2::uuid", [row.id, row.owner_id]);
  }
  return { sent };
}
