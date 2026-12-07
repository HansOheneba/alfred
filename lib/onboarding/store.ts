import type { SupabaseSettings } from "@/lib/config";
import { parseMinute } from "@/lib/accounts/settings-store";
import { convertSavedMoney } from "@/lib/money/convert";
import { query } from "@/lib/supabase/connection";
import { bracketFor, trackedCategories, type OnboardingAnswers } from "./answers";
import { flagsFor, frequencyOf } from "@/lib/reminders/frequency";
import { minuteFits, type SlotKey } from "@/lib/reminders/slot-range";

export type OnboardingStatus = { onboarded: boolean; currency: string };

export async function loadOnboardingStatus(settings: SupabaseSettings, ownerId: string): Promise<OnboardingStatus> {
  const rows = await query<{ onboarded: boolean; currency: string }>(
    settings,
    `select onboarded_at is not null as onboarded, currency from public.profiles where id = $1`,
    [ownerId],
  );
  return rows[0]
    ? { onboarded: rows[0].onboarded, currency: rows[0].currency }
    : { onboarded: false, currency: "GHS" };
}

/**
 * Saves onboarding in one statement: the profile answers, which check-ins come
 * and when, and the categories they picked to keep track of, with no
 * limit. Budgets they already have are left as they are.
 */
export async function saveOnboarding(input: {
  settings: SupabaseSettings;
  ownerId: string;
  answers: OnboardingAnswers;
  now: Date;
}): Promise<{ tracked: string[] }> {
  const { answers, ownerId, now } = input;
  const status = await query<{ currency: string }>(
    input.settings,
    `select currency from public.profiles where id = $1`,
    [ownerId],
  );
  if (!status[0]) throw new Error("Your profile is not ready yet.");
  let currency = status[0].currency;
  if (answers.currency && answers.currency !== currency) {
    // Anything already saved moves to the new currency, as a switch in Settings does.
    const conversion = await convertSavedMoney(input.settings, ownerId, answers.currency);
    if (!conversion.ok) throw new Error(conversion.text);
    currency = answers.currency;
  }
  const bracket = answers.incomeAmount ? bracketFor(Number(answers.incomeAmount)) : answers.incomeBracket ?? null;
  const tracked = trackedCategories(answers.budgets ?? []);
  const stamp = now.toISOString();
  const minute = (value: string, slot: SlotKey) => {
    const parsed = parseMinute(value);
    if (parsed === null || !minuteFits(slot, parsed)) throw new Error("Choose a valid check-in time.");
    return parsed;
  };
  const { morning, afternoon, evening } = answers.checkIns;
  // Check-ins come once a day or three times; any other mix is once a day.
  const on = flagsFor(frequencyOf({ morning: morning.enabled, commute: afternoon.enabled, evening: evening.enabled }));

  await query(
    input.settings,
    `with profile as (
       update public.profiles
          set preferred_name = case when $14::text <> '' then $14::text else preferred_name end,
              -- Income and where they keep money are no longer asked: what an earlier onboarding saved stays.
              income_bracket = coalesce($2, income_bracket), income_amount = coalesce($3::numeric, income_amount),
              money_places = coalesce($4::text[], money_places), currency = $12,
              onboarded_at = coalesce(onboarded_at, $5::timestamptz), updated_at = $5::timestamptz
        where id = $1
        returning id
     ), reminders as (
       update public.reminder_preferences
          set morning_enabled = $6, morning_minute = $7, commute_enabled = $8, commute_minute = $9,
              evening_enabled = $10, evening_minute = $11, updated_at = $5::timestamptz
        where owner_id = (select id from profile)
        returning owner_id
     )
     insert into public.tracked_categories (owner_id, category, created_at)
     select (select id from profile), category, $5::timestamptz
       from unnest($13::text[]) as category
      where exists (select 1 from profile)
     on conflict (owner_id, category) do nothing`,
    [
      ownerId, bracket, answers.incomeAmount ?? null, answers.moneyPlaces ?? null, stamp,
      on.morning, minute(morning.time, "morning"), on.commute, minute(afternoon.time, "commute"), on.evening, minute(evening.time, "evening"),
      currency, tracked,
      answers.preferredName?.trim() ?? "",
    ],
  );
  return { tracked };
}
