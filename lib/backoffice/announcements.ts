import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { PushFailure, pushConfiguration, sendAnnouncementPush, type PushConfiguration, type PushFetcher, type PushSubscriptionRecord } from "@/lib/notifications/push";
import { query } from "@/lib/supabase/connection";
import { ACCOUNT_BY_EMAIL, teamAction } from "@/lib/backoffice/team-action";
import { isShowMePage, type Audience, type PersonReach, type Reach, type ShowMe } from "@/lib/backoffice/audience";
import type { DataSource } from "@/lib/backoffice/source";

/**
 * The team's announcements: a title and a message sent from the back office to
 * phones, each person reached also finding it as a card from Alfred in Chat.
 */

export type Draft = { title: string; body: string; showMe?: ShowMe } & ({ audience: Exclude<Audience, "person"> } | { audience: "person"; email: string });

export type SentAnnouncement = { id: string; title: string; audience: Audience; email: string | null; delivered: number; sentAt: string };
export type SendResult = { people: number; phones: number; delivered: number };

const LIVE = "(s.expires_at is null or s.expires_at > now())";

export const REACH = `select count(*)::int as everyone,
    count(*) filter (where s.platform = 'iphone')::int as iphone,
    count(*) filter (where s.platform = 'android')::int as android
  from public.push_subscriptions s where ${LIVE}`;

export const PERSON_REACH = `select (select count(*)::int from public.push_subscriptions s where s.owner_id = u.id and ${LIVE}) as phones
  from auth.users u where lower(u.email) = $1`;

export const SENT = `select id::text, title, audience, target_email as email, delivered, created_at
  from public.team_announcements order by created_at desc limit 50`;

/** The phones a send goes to. $1 is the audience, $2 the person for "person". */
export const PHONES = `select s.id::text, s.owner_id::text, s.subscription from public.push_subscriptions s
  where ${LIVE} and case $1::text when 'everyone' then true when 'person' then s.owner_id = $2::uuid else s.platform = $1::text end
  order by s.created_at`;

export const INSERT_ANNOUNCEMENT = `insert into public.team_announcements (title, body, audience, target_owner_id, target_email, sent_by, phones, show_me)
  values ($1, $2, $3, $4::uuid, $5, $6::uuid, $7, $8) returning id::text`;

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

export async function loadPersonReach(settings: SupabaseSettings, email: string): Promise<PersonReach> {
  const row = (await query<{ phones: number }>(settings, PERSON_REACH, [email]))[0];
  return row ? { found: true, phones: row.phones } : { found: false };
}

export async function loadSent(settings: SupabaseSettings): Promise<SentAnnouncement[]> {
  const rows = await query<{ id: string; title: string; audience: Audience; email: string | null; delivered: number; created_at: Date }>(settings, SENT);
  return rows.map((row) => ({ id: row.id, title: row.title, audience: row.audience, email: row.email, delivered: row.delivered, sentAt: row.created_at.toISOString() }));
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
 * the pushes, so a tap on the notification opens a chat that already has it. One person gets the
 * card even with no phone.
 */
export const sendAnnouncement = (source: DataSource, draft: Draft, options: SendOptions = {}) =>
  teamAction<SendResult>("team_announce", source, async (memberId, { settings }) => {
    const config = options.config === undefined ? (process.env.ALFRED_PUSH_DELIVERY_ENABLED === "true" ? pushConfiguration().config : null) : options.config;
    if (!config) return { refused: "Phone notifications aren’t switched on here." };
    let personId: string | null = null;
    if (draft.audience === "person") {
      const found = (await query<{ id: string }>(settings, ACCOUNT_BY_EMAIL, [draft.email]))[0];
      if (!found) return { refused: "There’s no account with that email." };
      personId = found.id;
    }
    const phones = await query<Phone>(settings, PHONES, [draft.audience, personId]);
    if (!phones.length && !personId) return { refused: "No phones to send to yet." };
    const email = draft.audience === "person" ? draft.email : null;
    const showMe = isShowMePage(draft.showMe) ? draft.showMe : null;
    const id = (await query<{ id: string }>(settings, INSERT_ANNOUNCEMENT, [draft.title, draft.body, draft.audience, personId, email, memberId, phones.length, showMe]))[0].id;
    const owners = personId ? [personId] : [...new Set(phones.map((phone) => phone.owner_id))];
    const people = (await query(settings, INSERT_CHAT_CARDS, [id, draft.body, draft.title, owners, showMe])).length;
    const push = { id, title: draft.title, text: draft.body };
    const delivered = await pushAll(settings, phones, (phone) => sendAnnouncementPush(phone.subscription, config, push, options.fetcher), {
      concurrency: options.concurrency ?? PUSH_CONCURRENCY, budgetMs: options.budgetMs ?? PUSH_BUDGET_MS, clock: options.clock ?? Date.now,
    });
    await query(settings, FINISH_ANNOUNCEMENT, [id, people, delivered]);
    return {
      value: { people, phones: phones.length, delivered },
      log: { kind: "announced", title: draft.title, audience: draft.audience, email, delivered },
    };
  });
