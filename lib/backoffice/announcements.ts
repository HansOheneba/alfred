import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { PushFailure, pushConfiguration, sendAnnouncementPush, type PushConfiguration, type PushFetcher, type PushSubscriptionRecord } from "@/lib/notifications/push";
import { query } from "@/lib/supabase/connection";
import { teamAction } from "@/lib/backoffice/team-action";
import { isShowMePage, type Audience, type Person, type Reach, type ShowMe } from "@/lib/backoffice/audience";
import type { DataSource } from "@/lib/backoffice/source";

/**
 * The team's announcements: a title and a message sent from the back office to
 * devices, each person reached also finding it as a card from Alfred in Chat.
 */

export type Draft = { title: string; body: string; showMe?: ShowMe } & ({ audience: Exclude<Audience, "person"> } | { audience: "person"; emails: string[] });

export type SentAnnouncement = { id: string; title: string; audience: Audience; emails: string[]; delivered: number; sentAt: string };
export type SendResult = { people: number; phones: number; delivered: number };

const LIVE = "(s.expires_at is null or s.expires_at > now())";

export const REACH = `select count(*)::int as everyone,
    count(*) filter (where s.platform = 'iphone')::int as iphone,
    count(*) filter (where s.platform = 'android')::int as android
  from public.push_subscriptions s where ${LIVE}`;

/** Everyone with an account, for Choose people, with their live devices. */
export const PEOPLE = `select lower(u.email) as email, (select count(*)::int from public.push_subscriptions s where s.owner_id = u.id and ${LIVE}) as devices
  from auth.users u where u.email is not null order by lower(u.email) limit 5000`;

export const PEOPLE_BY_EMAIL = "select id::text, lower(email) as email from auth.users where lower(email) = any($1::text[])";

export const SENT = `select id::text, title, audience, coalesce(target_emails, array_remove(array[target_email], null)) as emails, delivered, created_at
  from public.team_announcements order by created_at desc limit 50`;

/** The devices a send goes to. $1 is the audience, $2 the people chosen for "person". */
export const PHONES = `select s.id::text, s.owner_id::text, s.subscription from public.push_subscriptions s
  where ${LIVE} and case $1::text when 'everyone' then true when 'person' then s.owner_id = any($2::uuid[]) else s.platform = $1::text end
  order by s.created_at`;

export const INSERT_ANNOUNCEMENT = `insert into public.team_announcements (title, body, audience, target_emails, sent_by, phones, show_me)
  values ($1, $2, $3, $4::text[], $5::uuid, $6, $7) returning id::text`;

/**
 * One card from Alfred in each reached person's chat. The intent (at most 40 characters) keeps the
 * new-message push from sending a second notification; the client id, with the announcement's id,
 * makes a repeat of the same send a no-op.
 */
export const INSERT_CHAT_CARDS = `insert into public.messages (conversation_id, owner_id, channel, role, body, client_id, intent, meta)
  select c.id, c.owner_id, 'web', 'assistant', $2, 'team_announce_' || $1, 'announcement:team', jsonb_build_object('teamAnnouncement', jsonb_strip_nulls(jsonb_build_object('title', $3::text, 'showMe', $5::text)))
  from public.conversations c where c.owner_id = any($4::uuid[])
  on conflict (owner_id, client_id, role) where client_id is not null do nothing
  returning owner_id`;

export const FINISH_ANNOUNCEMENT = "update public.team_announcements set people = $2, delivered = $3 where id = $1::uuid";
export const FORGET_PHONE = "delete from public.push_subscriptions where id = $1::uuid";

export async function loadReach(settings: SupabaseSettings): Promise<Reach> {
  const row = (await query<Reach>(settings, REACH))[0];
  return { everyone: row?.everyone ?? 0, iphone: row?.iphone ?? 0, android: row?.android ?? 0 };
}

export async function loadPeople(settings: SupabaseSettings): Promise<Person[]> {
  return query<Person>(settings, PEOPLE);
}

export async function loadSent(settings: SupabaseSettings): Promise<SentAnnouncement[]> {
  const rows = await query<{ id: string; title: string; audience: Audience; emails: string[]; delivered: number; created_at: Date }>(settings, SENT);
  return rows.map((row) => ({ id: row.id, title: row.title, audience: row.audience, emails: row.emails, delivered: row.delivered, sentAt: row.created_at.toISOString() }));
}

/** Pushes go a few at a time, and stop early enough to answer before the request runs out. */
export type SendOptions = { fetcher?: PushFetcher; config?: PushConfiguration | null; concurrency?: number; budgetMs?: number; clock?: () => number };
export const PUSH_CONCURRENCY = 10;
export const PUSH_BUDGET_MS = 40_000;
/** A send waits at most this long for one push (sendAnnouncementPush gives up at 15s), so it starts none after the budget less this. */
const PUSH_TIMEOUT_MS = 15_000;

type Phone = { id: string; owner_id: string; subscription: PushSubscriptionRecord };

/** Sends to every phone it can within the budget; the count is the pushes the push service took. Phones that are gone are forgotten. */
async function pushAll(settings: SupabaseSettings, phones: Phone[], send: (phone: Phone) => Promise<Response>, options: Required<Pick<SendOptions, "concurrency" | "budgetMs" | "clock">>): Promise<number> {
  const stopAt = options.clock() + options.budgetMs - PUSH_TIMEOUT_MS;
  let next = 0, delivered = 0;
  const worker = async () => {
    while (next < phones.length && options.clock() < stopAt) {
      const phone = phones[next++];
      try {
        const response = await send(phone);
        if (response.status >= 200 && response.status < 300) delivered++;
        else if (response.status === 404 || response.status === 410) await query(settings, FORGET_PHONE, [phone.id]);
      } catch (error) {
        if (!(error instanceof PushFailure)) logError("team_announcement_push", error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(options.concurrency, phones.length) }, worker));
  return delivered;
}

/**
 * Sends an announcement on the database the page shows: the row first, then the chat cards, then
 * the pushes, so a tap on the notification opens a chat that already has it. Chosen people get the
 * card even with no device.
 */
export const sendAnnouncement = (source: DataSource, draft: Draft, options: SendOptions = {}) =>
  teamAction<SendResult>("team_announce", source, async (memberId, { settings }) => {
    const config = options.config === undefined ? (process.env.ALFRED_PUSH_DELIVERY_ENABLED === "true" ? pushConfiguration().config : null) : options.config;
    if (!config) return { refused: "Phone notifications aren’t switched on here." };
    const emails = draft.audience === "person" ? [...new Set(draft.emails)] : null;
    let chosen: string[] | null = null;
    if (emails) {
      const found = await query<{ id: string; email: string }>(settings, PEOPLE_BY_EMAIL, [emails]);
      const missing = emails.find((email) => !found.some((person) => person.email === email));
      if (missing) return { refused: `There’s no account for ${missing}.` };
      chosen = found.map((person) => person.id);
    }
    const phones = await query<Phone>(settings, PHONES, [draft.audience, chosen]);
    if (!phones.length && !chosen) return { refused: "No devices to send to yet." };
    const showMe = isShowMePage(draft.showMe) ? draft.showMe : null;
    const id = (await query<{ id: string }>(settings, INSERT_ANNOUNCEMENT, [draft.title, draft.body, draft.audience, emails, memberId, phones.length, showMe]))[0].id;
    const owners = chosen ?? [...new Set(phones.map((phone) => phone.owner_id))];
    const people = (await query(settings, INSERT_CHAT_CARDS, [id, draft.body, draft.title, owners, showMe])).length;
    const push = { id, title: draft.title, text: draft.body };
    const delivered = await pushAll(settings, phones, (phone) => sendAnnouncementPush(phone.subscription, config, push, options.fetcher), {
      concurrency: options.concurrency ?? PUSH_CONCURRENCY, budgetMs: options.budgetMs ?? PUSH_BUDGET_MS, clock: options.clock ?? Date.now,
    });
    await query(settings, FINISH_ANNOUNCEMENT, [id, people, delivered]);
    return {
      value: { people, phones: phones.length, delivered },
      log: { kind: "announced", title: draft.title, audience: draft.audience, emails: emails ?? [], delivered },
    };
  });
