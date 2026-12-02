import type { SupabaseSettings } from "@/lib/config";
import type { CommunicationPreference, UserProfile } from "@/lib/config";
import { DatabaseError } from "@/lib/errors";
import { createSupabaseAccountDirectory } from "@/lib/accounts/supabase-directory";
import { parseTelegramUserId } from "@/lib/accounts/directory";
import { findAnyInvite } from "@/lib/auth/invites";
import { INVITED_FROM_WAITLIST, LEAVE_WAITLIST } from "@/lib/waitlist/invite";
import { query } from "@/lib/supabase/connection";
import { convertSavedMoney } from "@/lib/money/convert";
import { fitMinute, minuteFits, type SlotKey } from "@/lib/reminders/slot-range";

export type AccountSettings = {
  preferredName: string;
  currency: string;
  timezone: string;
  communicationPreference: CommunicationPreference;
  financialGoals: string;
  telegramUserId: string;
  telegramLocked: boolean;
  morningEnabled: boolean;
  commuteEnabled: boolean;
  eveningEnabled: boolean;
  morningTime: string;
  commuteTime: string;
  eveningTime: string;
};

type SettingsRow = {
  preferred_name: string;
  currency: string;
  timezone: string;
  communication_preference: CommunicationPreference;
  financial_goals: string;
  telegram_user_id: string | null;
  locked_at: Date | null;
  morning_enabled: boolean;
  commute_enabled: boolean;
  evening_enabled: boolean;
  morning_minute: number;
  commute_minute: number;
  evening_minute: number;
};

export function formatMinute(minute: number): string {
  const hour = Math.floor(minute / 60);
  const rest = minute % 60;
  return `${String(hour).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

/** What Settings shows: a time saved outside its part of the day shows as the nearest time inside it. */
export function formatSlotMinute(slot: SlotKey, minute: number): string {
  return formatMinute(fitMinute(slot, minute));
}

/** The three times as minutes, or null when one is unreadable or outside its part of the day. */
export function slotMinutes(next: Pick<AccountSettings, "morningTime" | "commuteTime" | "eveningTime">): { morning: number; commute: number; evening: number } | null {
  const morning = parseMinute(next.morningTime), commute = parseMinute(next.commuteTime), evening = parseMinute(next.eveningTime);
  if (morning == null || commute == null || evening == null) return null;
  if (!minuteFits("morning", morning) || !minuteFits("commute", commute) || !minuteFits("evening", evening)) return null;
  return { morning, commute, evening };
}

export function parseMinute(value: string): number | null {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/**
 * Makes sure a signed-in person has an account. A new account needs an invite
 * (see lib/auth/invites.ts); its Telegram ID, if the invite has one, is linked
 * straight away. If another account already holds that ID it stays there.
 */
export async function openAccount(
  settings: SupabaseSettings,
  user: { id: string; email?: string | null },
): Promise<"ready" | "not_invited"> {
  const existing = await query<{ id: string; telegram_ready: boolean; conversation_ready: boolean; reminders_ready: boolean }>(
    settings,
    `select p.id, t.owner_id is not null as telegram_ready,
            c.owner_id is not null as conversation_ready, r.owner_id is not null as reminders_ready
     from public.profiles p
     left join public.telegram_accounts t on t.owner_id = p.id
     left join public.conversations c on c.owner_id = p.id
     left join public.reminder_preferences r on r.owner_id = p.id
     where p.id = $1`,
    [user.id],
  );
  if (existing.length > 0) {
    const row = existing[0];
    if (!row.telegram_ready || !row.conversation_ready || !row.reminders_ready) await ensureAccount(settings, user.id);
    return "ready";
  }
  return provisionInvitedAccount(settings, user);
}

async function provisionInvitedAccount(settings: SupabaseSettings, user: { id: string; email?: string | null }): Promise<"ready" | "not_invited"> {
  const invite = await findAnyInvite(user.email, async (email) => (await query(settings, INVITED_FROM_WAITLIST, [email])).length > 0);
  if (!invite) return "not_invited";
  await ensureAccount(settings, user.id);
  if (invite.telegramUserId) await createSupabaseAccountDirectory(settings).updateTelegramId(user.id, invite.telegramUserId);
  // They're in now, so their email comes off the waitlist.
  if (invite.fromWaitlist) await query(settings, LEAVE_WAITLIST, [invite.email]).catch(() => undefined);
  return "ready";
}

/**
 * Opens an authenticated owner's account with one joined read. Keeping the
 * normal path to one query leaves room in the small pool for page data and
 * concurrent owner-scoped API reads. Only missing rows need provisioning.
 */
export async function openOwnerProfile(
  settings: SupabaseSettings,
  user: { id: string; email?: string | null },
): Promise<UserProfile | "not_invited" | null> {
  const directory = createSupabaseAccountDirectory(settings);
  const existing = await directory.loadOwnerWithReadiness(user.id);
  if (existing?.ready) return existing.profile;
  if (existing) await ensureAccount(settings, user.id);
  else if (await provisionInvitedAccount(settings, user) === "not_invited") return "not_invited";
  return directory.loadOwner(user.id);
}

export async function ensureAccount(settings: SupabaseSettings, ownerId: string): Promise<void> {
  await query(
    settings,
    `insert into public.profiles (id) values ($1) on conflict (id) do nothing`,
    [ownerId],
  );
  await query(
    settings,
    `insert into public.telegram_accounts (owner_id) values ($1) on conflict (owner_id) do nothing`,
    [ownerId],
  );
  await query(
    settings,
    `insert into public.conversations (owner_id) values ($1) on conflict (owner_id) do nothing`,
    [ownerId],
  );
  await query(
    settings,
    `insert into public.reminder_preferences (owner_id) values ($1) on conflict (owner_id) do nothing`,
    [ownerId],
  );
}

async function readAccountSettings(settings: SupabaseSettings, ownerId: string): Promise<SettingsRow | undefined> {
  const rows = await query<SettingsRow>(
    settings,
    `select p.preferred_name, p.currency, p.timezone, p.communication_preference, p.financial_goals,
            t.telegram_user_id::text, t.locked_at,
            r.morning_enabled, r.commute_enabled, r.evening_enabled,
            r.morning_minute, r.commute_minute, r.evening_minute
     from public.profiles p
     join public.telegram_accounts t on t.owner_id = p.id
     join public.conversations c on c.owner_id = p.id
     join public.reminder_preferences r on r.owner_id = p.id
     where p.id = $1`,
    [ownerId],
  );
  return rows[0];
}

export async function loadAccountSettings(settings: SupabaseSettings, ownerId: string): Promise<AccountSettings> {
  // Normal reads do not issue speculative inserts. Missing companion rows retain
  // the existing owner-scoped repair path; failed reads never trigger a repair.
  let row = await readAccountSettings(settings, ownerId);
  if (!row) {
    await ensureAccount(settings, ownerId);
    row = await readAccountSettings(settings, ownerId);
  }
  if (!row) throw new DatabaseError("The account profile is missing.");
  return {
    preferredName: row.preferred_name,
    currency: row.currency,
    timezone: row.timezone,
    communicationPreference: row.communication_preference,
    financialGoals: row.financial_goals,
    telegramUserId: row.telegram_user_id ?? "",
    telegramLocked: row.locked_at != null,
    morningEnabled: row.morning_enabled,
    commuteEnabled: row.commute_enabled,
    eveningEnabled: row.evening_enabled,
    morningTime: formatSlotMinute("morning", row.morning_minute),
    commuteTime: formatSlotMinute("commute", row.commute_minute),
    eveningTime: formatSlotMinute("evening", row.evening_minute),
  };
}

export async function saveAccountSettings(
  settings: SupabaseSettings,
  ownerId: string,
  next: AccountSettings,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const minutes = slotMinutes(next);
  if (!minutes) return { ok: false, message: "Morning is before noon, afternoon is 12 to 4 PM, and evening is after 5 PM." };
  const { morning, commute, evening } = minutes;
  const current = await loadAccountSettings(settings, ownerId);
  const submitted = next.telegramUserId.trim();
  if (current.telegramLocked && submitted !== current.telegramUserId) {
    return { ok: false, message: "Your Telegram ID is locked because Alfred has already received a message from it." };
  }
  if (!current.telegramLocked && submitted) {
    const telegramUserId = parseTelegramUserId(submitted);
    if (telegramUserId == null) return { ok: false, message: "Enter the numeric Telegram user ID." };
    if (String(telegramUserId) !== current.telegramUserId) {
      const result = await createSupabaseAccountDirectory(settings).updateTelegramId(ownerId, telegramUserId);
      if (result === "taken") return { ok: false, message: "That Telegram ID is already saved on another account." };
      if (result === "locked") {
        return { ok: false, message: "Your Telegram ID is locked because Alfred has already received a message from it." };
      }
      if (result !== "updated") return { ok: false, message: "The Telegram ID could not be saved." };
    }
  }
  if (!current.telegramLocked && !submitted && current.telegramUserId) {
    const cleared = await query(
      settings,
      `update public.telegram_accounts
       set telegram_user_id = null, updated_at = now()
       where owner_id = $1 and locked_at is null
       returning owner_id`,
      [ownerId],
    );
    if (!cleared[0]) {
      return { ok: false, message: "Your Telegram ID is locked because Alfred has already received a message from it." };
    }
  }
  // A currency switch moves everything saved into the new one at today's
  // rates, so it never hides earlier payments or budgets. Other saves leave
  // amounts alone.
  if (next.currency !== current.currency) {
    const conversion = await convertSavedMoney(settings, ownerId, next.currency);
    if (!conversion.ok) return { ok: false, message: conversion.text };
  }
  await query(
    settings,
    `update public.profiles
     set preferred_name = $2, currency = $3, timezone = $4, communication_preference = $5,
         financial_goals = $6, updated_at = now()
     where id = $1`,
    [ownerId, next.preferredName.trim(), next.currency, next.timezone, next.communicationPreference, next.financialGoals.trim()],
  );
  await query(
    settings,
    `update public.reminder_preferences
     set morning_enabled = $2, commute_enabled = $3, evening_enabled = $4,
         morning_minute = $5, commute_minute = $6, evening_minute = $7, updated_at = now()
     where owner_id = $1`,
    [ownerId, next.morningEnabled, next.commuteEnabled, next.eveningEnabled, morning, commute, evening],
  );
  return { ok: true };
}
