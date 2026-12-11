import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { PushFailure, pushConfiguration, sendAnnouncementPush, type PushConfiguration, type PushFetcher, type PushSubscriptionRecord } from "@/lib/notifications/push";
import { query } from "@/lib/supabase/connection";
import { teamAction } from "@/lib/backoffice/team-action";
import { byEmail, inApp, type Audience, type Channel, type Person, type Reach } from "@/lib/backoffice/audience";
import { announcementEmail } from "@/lib/email/announcement-template";
import { readResendConfig, sendResendBatch, type ResendConfig } from "@/lib/email/resend";
import type { DataSource } from "@/lib/backoffice/source";
import { updatesHeadline, type Update } from "@/lib/whats-new";

/**
 * The team's posts, sent from the back office in app (to devices, each person reached also finding
 * it as a card from Alfred in Chat), by email, or both. An announcement is a title and a message;
 * a What's new is a title and a list of updates, goes to everyone, and stays on the What's new page.
 */

export type Kind = "announcement" | "whats_new";
/** With updates it's a What's new, and the body is the updates as text. */
export type Draft = { title: string; body: string; channel: Channel; updates?: Update[] } & ({ audience: Exclude<Audience, "person"> } | { audience: "person"; emails: string[] });

export type SentAnnouncement = { id: string; kind: Kind; title: string; audience: Audience; channel: Channel; emails: string[]; delivered: number; emailed: number; sentAt: string };
export type SendResult = { people: number; phones: number; delivered: number; emailed: number };

const LIVE = "(s.expires_at is null or s.expires_at > now())";

export const REACH = `select count(*)::int as everyone,
    count(*) filter (where s.platform = 'iphone')::int as iphone,
    count(*) filter (where s.platform = 'android')::int as android
  from public.push_subscriptions s where ${LIVE}`;

/** Whether someone gets the team's news by email: on unless they turned it off. */
const NEWS = "coalesce((select e.news from public.email_preferences e where e.owner_id = u.id), true)";
const HAS_PLATFORM = (platform: string) => `exists (select 1 from public.push_subscriptions s where s.owner_id = u.id and ${LIVE} and s.platform = ${platform})`;

/** The emails each choice reaches: accounts with news emails on, and for iPhone or Android, a live device of that kind. */
export const EMAIL_REACH = `select count(*)::int as everyone,
    count(*) filter (where ${HAS_PLATFORM("'iphone'")})::int as iphone,
    count(*) filter (where ${HAS_PLATFORM("'android'")})::int as android
  from auth.users u join public.profiles p on p.id = u.id where u.email is not null and ${NEWS}`;

/** Everyone with an account, for Choose people, with their live devices and whether they get news emails. */
export const PEOPLE = `select lower(u.email) as email, (select count(*)::int from public.push_subscriptions s where s.owner_id = u.id and ${LIVE}) as devices, ${NEWS} as news
  from auth.users u where u.email is not null order by lower(u.email) limit 5000`;

/** Who an email send could go to. $1 is the audience, $2 the people chosen for "person". */
const EMAIL_AUDIENCE = `u.email is not null and case $1::text when 'everyone' then true when 'person' then u.id = any($2::uuid[]) else ${HAS_PLATFORM("$1::text")} end`;
/** Each of them gets a stop link, so each needs a row; one they already have is left alone. */
export const EMAIL_ROWS = `insert into public.email_preferences (owner_id)
  select u.id from auth.users u join public.profiles p on p.id = u.id where ${EMAIL_AUDIENCE}
  on conflict (owner_id) do nothing`;
export const EMAIL_TO = `select lower(u.email) as email, e.stop_token::text as token
  from auth.users u join public.email_preferences e on e.owner_id = u.id
  where ${EMAIL_AUDIENCE} and e.news order by lower(u.email)`;

export const PEOPLE_BY_EMAIL = "select id::text, lower(email) as email from auth.users where lower(email) = any($1::text[])";

export const SENT = `select id::text, kind, title, audience, channel, coalesce(target_emails, array_remove(array[target_email], null)) as emails, delivered, emailed, created_at
  from public.team_announcements order by created_at desc limit 50`;

/** The devices a send goes to. $1 is the audience, $2 the people chosen for "person". */
export const PHONES = `select s.id::text, s.owner_id::text, s.subscription from public.push_subscriptions s
  where ${LIVE} and case $1::text when 'everyone' then true when 'person' then s.owner_id = any($2::uuid[]) else s.platform = $1::text end
  order by s.created_at`;

/** Everyone with a chat, so an Everyone post reaches each one, phone or not. */
export const CHAT_OWNERS = "select distinct owner_id::text as id from public.conversations";

export const INSERT_ANNOUNCEMENT = `insert into public.team_announcements (title, body, audience, target_emails, sent_by, phones, channel, kind, updates)
  values ($1, $2, $3, $4::text[], $5::uuid, $6, $7, $8, $9::jsonb) returning id::text`;

/**
 * One card from Alfred in each reached person's chat. The intent (at most 40 characters) keeps the
 * new-message push from sending a second notification; the client id, with the announcement's id,
 * makes a repeat of the same send a no-op.
 */
export const INSERT_CHAT_CARDS = `insert into public.messages (conversation_id, owner_id, channel, role, body, client_id, intent, meta)
  select c.id, c.owner_id, 'web', 'assistant', $2, 'team_announce_' || $1, 'announcement:team', jsonb_build_object('teamAnnouncement', jsonb_build_object('title', $3::text) || case when jsonb_array_length($5::jsonb) > 0 then jsonb_build_object('updates', $5::jsonb) else '{}'::jsonb end)
  from public.conversations c where c.owner_id = any($4::uuid[])
  on conflict (owner_id, client_id, role) where client_id is not null do nothing
  returning owner_id`;

export const FINISH_ANNOUNCEMENT = "update public.team_announcements set people = $2, delivered = $3, emailed = $4 where id = $1::uuid";
export const FORGET_PHONE = "delete from public.push_subscriptions where id = $1::uuid";

type Counts = { everyone: number; iphone: number; android: number };
const counts = (row: Counts | undefined): Counts => ({ everyone: row?.everyone ?? 0, iphone: row?.iphone ?? 0, android: row?.android ?? 0 });

export async function loadReach(settings: SupabaseSettings): Promise<Reach> {
  const [devices, emails] = await Promise.all([query<Counts>(settings, REACH), query<Counts>(settings, EMAIL_REACH)]);
  return { devices: counts(devices[0]), emails: counts(emails[0]) };
}

export async function loadPeople(settings: SupabaseSettings): Promise<Person[]> {
  return query<Person>(settings, PEOPLE);
}

export async function loadSent(settings: SupabaseSettings): Promise<SentAnnouncement[]> {
  const rows = await query<{ id: string; kind: Kind; title: string; audience: Audience; channel: Channel; emails: string[]; delivered: number; emailed: number; created_at: Date }>(settings, SENT);
  return rows.map((row) => ({ id: row.id, kind: row.kind, title: row.title, audience: row.audience, channel: row.channel, emails: row.emails, delivered: row.delivered, emailed: row.emailed, sentAt: row.created_at.toISOString() }));
}

/** Pushes go a few at a time, and stop early enough to answer before the request runs out. */
export type SendOptions = { fetcher?: PushFetcher; config?: PushConfiguration | null; concurrency?: number; budgetMs?: number; clock?: () => number; resend?: ResendConfig | null; emailFetch?: typeof fetch };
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

/** Resend takes up to 100 emails in one request. */
export const EMAIL_BATCH = 100;

type Recipient = { email: string; token: string };

/** Sends the email in batches, each with its own stop link; the count is the emails Resend took. */
async function emailAll(recipients: Recipient[], draft: Draft, appUrl: string, resend: ResendConfig, fetcher?: typeof fetch): Promise<number> {
  const email = await announcementEmail({ title: draft.title, body: draft.body, updates: draft.updates, appUrl });
  let emailed = 0;
  for (let start = 0; start < recipients.length; start += EMAIL_BATCH) {
    const batch = recipients.slice(start, start + EMAIL_BATCH).map((person) => email(person.email, person.token));
    const sent = await sendResendBatch(resend, batch, fetcher);
    if (sent.ok) emailed += batch.length;
    else logError("team_announcement_email", new Error(sent.message));
  }
  return emailed;
}

/**
 * Sends an announcement on the database the page shows. In app: the row first, then the chat
 * cards, then the pushes, so a tap on the notification opens a chat that already has it; Everyone
 * and chosen people get the card even with no device. By email: to everyone the choice covers who hasn't
 * turned news emails off.
 */
export const sendAnnouncement = (source: DataSource, draft: Draft, options: SendOptions = {}) =>
  teamAction<SendResult>("team_announce", source, async (memberId, { settings, appUrl }) => {
    const app = inApp(draft.channel), mail = byEmail(draft.channel);
    const kind: Kind = draft.updates?.length ? "whats_new" : "announcement";
    const config = !app ? null : options.config === undefined ? (process.env.ALFRED_PUSH_DELIVERY_ENABLED === "true" ? pushConfiguration().config : null) : options.config;
    if (app && !config) return { refused: "Phone notifications aren’t switched on here." };
    const resend = !mail ? null : options.resend === undefined ? readResendConfig() : options.resend;
    if (mail && !resend) return { refused: "Email isn’t set up here." };
    const emails = draft.audience === "person" ? [...new Set(draft.emails)] : null;
    let chosen: string[] | null = null;
    if (emails) {
      const found = await query<{ id: string; email: string }>(settings, PEOPLE_BY_EMAIL, [emails]);
      const missing = emails.find((email) => !found.some((person) => person.email === email));
      if (missing) return { refused: `There’s no account for ${missing}.` };
      chosen = found.map((person) => person.id);
    }
    const phones = app ? await query<Phone>(settings, PHONES, [draft.audience, chosen]) : [];
    if (mail) await query(settings, EMAIL_ROWS, [draft.audience, chosen]);
    const recipients = mail ? await query<Recipient>(settings, EMAIL_TO, [draft.audience, chosen]) : [];
    const owners = !app ? [] : chosen ?? (draft.audience === "everyone" ? (await query<{ id: string }>(settings, CHAT_OWNERS)).map((owner) => owner.id) : [...new Set(phones.map((phone) => phone.owner_id))]);
    if (!phones.length && !owners.length && !recipients.length) return { refused: mail && !app ? "No one to email yet." : "No devices to send to yet." };
    const id = (await query<{ id: string }>(settings, INSERT_ANNOUNCEMENT, [draft.title, draft.body, draft.audience, emails, memberId, phones.length, draft.channel, kind, JSON.stringify(draft.updates ?? [])]))[0].id;
    const people = owners.length ? (await query(settings, INSERT_CHAT_CARDS, [id, draft.body, draft.title, owners, JSON.stringify(draft.updates ?? [])])).length : 0;
    const push = { id, title: draft.title, text: draft.updates?.length ? updatesHeadline(draft.updates) : draft.body };
    const [delivered, emailed] = await Promise.all([
      config && phones.length ? pushAll(settings, phones, (phone) => sendAnnouncementPush(phone.subscription, config, push, options.fetcher), {
        concurrency: options.concurrency ?? PUSH_CONCURRENCY, budgetMs: options.budgetMs ?? PUSH_BUDGET_MS, clock: options.clock ?? Date.now,
      }) : Promise.resolve(0),
      resend && recipients.length ? emailAll(recipients, draft, appUrl, resend, options.emailFetch) : Promise.resolve(0),
    ]);
    await query(settings, FINISH_ANNOUNCEMENT, [id, people, delivered, emailed]);
    return {
      value: { people, phones: phones.length, delivered, emailed },
      log: { kind: "announced", post: kind, title: draft.title, audience: draft.audience, channel: draft.channel, emails: emails ?? [], delivered, emailed },
    };
  });
