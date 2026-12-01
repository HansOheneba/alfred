import type { SupabaseSettings } from "@/lib/config";
import { parseMinute } from "@/lib/accounts/settings-store";
import { convertSavedMoney } from "@/lib/money/convert";
import { query } from "@/lib/supabase/connection";
import { bracketFor, trackedCategories, type InvestChoice, type OnboardingAnswers } from "./answers";

export type OnboardingStatus = { onboarded: boolean; investChoice: InvestChoice | null; currency: string };

export async function loadOnboardingStatus(settings: SupabaseSettings, ownerId: string): Promise<OnboardingStatus> {
  const rows = await query<{ onboarded: boolean; invest_choice: InvestChoice | null; currency: string }>(
    settings,
    `select onboarded_at is not null as onboarded, invest_choice, currency from public.profiles where id = $1`,
    [ownerId],
  );
  return rows[0]
    ? { onboarded: rows[0].onboarded, investChoice: rows[0].invest_choice, currency: rows[0].currency }
    : { onboarded: false, investChoice: null, currency: "GHS" };
}

/**
 * Saves onboarding in one statement: the profile answers, check-in times and
 * reminder strength, and the categories they picked to keep track of, with no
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
  const bracket = answers.incomeAmount ? bracketFor(Number(answers.incomeAmount)) : answers.incomeBracket;
  const tracked = trackedCategories(answers.budgets);
  const stamp = now.toISOString();
  const minute = (value: string) => {
    const parsed = parseMinute(value);
    if (parsed === null) throw new Error("Choose a valid check-in time.");
    return parsed;
  };
  const { morning, afternoon, evening } = answers.checkIns;

  await query(
    input.settings,
    `with profile as (
       update public.profiles
          set preferred_name = case when $16::text <> '' then $16::text else preferred_name end,
              income_bracket = $2, income_amount = $3::numeric, money_places = $4::text[], invest_choice = $5, currency = $14,
              onboarded_at = coalesce(onboarded_at, $6::timestamptz), updated_at = $6::timestamptz
        where id = $1
        returning id
     ), reminders as (
       update public.reminder_preferences
          set morning_enabled = $7, morning_minute = $8, commute_enabled = $9, commute_minute = $10,
              evening_enabled = $11, evening_minute = $12, reminder_strength = $13, updated_at = $6::timestamptz
        where owner_id = (select id from profile)
        returning owner_id
     )
     insert into public.tracked_categories (owner_id, category, created_at)
     select (select id from profile), category, $6::timestamptz
       from unnest($15::text[]) as category
      where exists (select 1 from profile)
     on conflict (owner_id, category) do nothing`,
    [
      ownerId, bracket, answers.incomeAmount, answers.moneyPlaces, answers.investChoice, stamp,
      morning.enabled, minute(morning.time), afternoon.enabled, minute(afternoon.time), evening.enabled, minute(evening.time),
      answers.reminderStrength, currency, tracked,
      answers.preferredName?.trim() ?? "",
    ],
  );
  return { tracked };
}
