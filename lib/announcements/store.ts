import type { MessageLog } from "@/lib/accounts/messages";
import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";
import { ANNOUNCEMENT_IDS, ANNOUNCEMENTS, type AnnouncementAnswer, type AnnouncementId, type Audience } from "./catalog";

/** A text has reached Alfred through their key, or a payment text has been filed for them. */
export async function balanceTextsConnected(settings: SupabaseSettings, ownerId: string): Promise<boolean> {
  const rows = await query<{ connected: boolean }>(
    settings,
    `select exists (select 1 from public.ingest_tokens where owner_id = $1::uuid and last_used_at is not null)
         or exists (select 1 from public.bank_messages where owner_id = $1::uuid) as connected`,
    [ownerId],
  );
  return rows[0]?.connected === true;
}

/** Marks it seen. True only for the first caller, so the pop-up and Alfred's message come once. */
async function claim(settings: SupabaseSettings, ownerId: string, id: AnnouncementId, now: Date): Promise<boolean> {
  const rows = await query<{ announcement: string }>(
    settings,
    `insert into public.announcements (owner_id, announcement, seen_at) values ($1::uuid, $2::text, $3::timestamptz)
     on conflict (owner_id, announcement) do nothing
     returning announcement`,
    [ownerId, id, now.toISOString()],
  );
  return rows.length > 0;
}

async function release(settings: SupabaseSettings, ownerId: string, id: AnnouncementId): Promise<void> {
  await query(settings, `delete from public.announcements where owner_id = $1::uuid and announcement = $2::text and answer is null`, [ownerId, id]);
}

/** The first answer stands; later ones change nothing. Works for one never shown too. True only for the first answer. */
export async function answerAnnouncement(settings: SupabaseSettings, ownerId: string, id: AnnouncementId, answer: AnnouncementAnswer | "onboarding", now: Date): Promise<boolean> {
  const rows = await query<{ announcement: string }>(
    settings,
    `insert into public.announcements (owner_id, announcement, seen_at, answer, answered_at)
     values ($1::uuid, $2::text, $4::timestamptz, $3::text, $4::timestamptz)
     on conflict (owner_id, announcement) do update
       set answer = excluded.answer, answered_at = excluded.answered_at
       where public.announcements.answer is null
     returning announcement`,
    [ownerId, id, answer, now.toISOString()],
  );
  return rows.length > 0;
}

/**
 * Not now, from Chat or the pop-up: their answer and Alfred's reply go into
 * Chat, so they know where to find it later. Only the first answer gets them,
 * and Alfred isn't asked anything: the reply is fixed.
 */
export async function answerNotNow(input: { settings: SupabaseSettings; log: MessageLog; ownerId: string; id: AnnouncementId; now: Date }): Promise<void> {
  const { settings, log, ownerId, id, now } = input;
  if (!(await answerAnnouncement(settings, ownerId, id, "not_now", now))) return;
  const clientId = `announce_${id}_not_now`;
  await log.append({ ownerId, role: "user", channel: "web", body: "Not now", clientId, intent: `announcement:${id}` });
  await log.append({ ownerId, role: "assistant", channel: "web", body: ANNOUNCEMENTS[id].notNow, clientId, intent: `announcement:${id}` });
}

/** Seen but not answered yet: Chat keeps their answer chips. */
export async function openAnnouncements(settings: SupabaseSettings, ownerId: string): Promise<Set<AnnouncementId>> {
  const rows = await query<{ announcement: AnnouncementId }>(
    settings,
    `select announcement from public.announcements where owner_id = $1::uuid and answer is null`,
    [ownerId],
  );
  return new Set(rows.map((row) => row.announcement));
}

/** Onboarding showed these features on this device, so they are never announced to this person. */
export async function coveredByOnboarding(settings: SupabaseSettings, ownerId: string, device: Pick<Audience, "userAgent" | "bankTextsOn">, now: Date): Promise<void> {
  for (const id of ANNOUNCEMENT_IDS) {
    if (ANNOUNCEMENTS[id].inOnboarding(device)) await answerAnnouncement(settings, ownerId, id, "onboarding", now);
  }
}

/**
 * Home has opened. The first announcement this person should hear and hasn't
 * seen is marked seen and Alfred's message goes into Chat, in that order; if the
 * message can't be saved it's left unseen to try next time. Returns it for the
 * pop-up, or null.
 */
export async function announceOnHome(input: {
  settings: SupabaseSettings;
  log: MessageLog;
  ownerId: string;
  audience: Omit<Audience, "textsConnected">;
  now: Date;
}): Promise<AnnouncementId | null> {
  const { settings, ownerId, now } = input;
  let textsConnected: boolean | null = null;
  for (const id of ANNOUNCEMENT_IDS) {
    const announcement = ANNOUNCEMENTS[id];
    // Cheap checks first; the database is asked only when the device and the switch fit.
    if (!announcement.shows({ ...input.audience, textsConnected: false })) continue;
    textsConnected ??= await balanceTextsConnected(settings, ownerId);
    if (!announcement.shows({ ...input.audience, textsConnected })) continue;
    if (!(await claim(settings, ownerId, id, now))) continue;
    try {
      await input.log.append({ ownerId, role: "assistant", channel: "web", body: announcement.chat, clientId: `announce_${id}`, intent: `announcement:${id}`, announcement: id });
    } catch (error) {
      await release(settings, ownerId, id).catch(() => undefined);
      throw error;
    }
    return id;
  }
  return null;
}
