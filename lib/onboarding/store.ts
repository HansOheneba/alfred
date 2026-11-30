import { randomUUID } from "node:crypto";

import type { SupabaseSettings } from "@/lib/config";
import { zonedYmd } from "@/lib/finance/dates";
import { parseMinute } from "@/lib/accounts/settings-store";
import { convertSavedMoney } from "@/lib/money/convert";
import { query } from "@/lib/supabase/connection";
import { bracketFor, startingBudgets, type InvestChoice, type OnboardingAnswers } from "./answers";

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
 * reminder strength, and a starting budget for each category they picked. A
 * budget they already have for this month is kept as it is.
 */
export async function saveOnboarding(input: {
  settings: SupabaseSettings;
  ownerId: string;
  answers: OnboardingAnswers;
  now: Date;
}): Promise<{ budgets: { category: string; amount: string; currency: string }[] }> {
  const { answers, ownerId, now } = input;
  const status = await query<{ currency: string; timezone: string }>(
    input.settings,
    `select currency, timezone from public.profiles where id = $1`,
    [ownerId],
  );
  if (!status[0]) throw new Error("Your profile is not ready yet.");
  const { timezone } = status[0];
  let currency = status[0].currency;
  if (answers.currency && answers.currency !== currency) {
    // Anything already saved moves to the new currency, as a switch in Settings does.
    const conversion = await convertSavedMoney(input.settings, ownerId, answers.currency);
    if (!conversion.ok) throw new Error(conversion.text);
    currency = answers.currency;
  }
  const bracket = answers.incomeAmount ? bracketFor(Number(answers.incomeAmount)) : answers.incomeBracket;
  const budgets = startingBudgets({ ...answers, incomeBracket: bracket });
  const period = zonedYmd(now, timezone).slice(0, 7);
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
          set income_bracket = $2, income_amount = $3::numeric, money_places = $4::text[], invest_choice = $5, currency = $15,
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
     insert into public.budgets (budget_id, user_id, owner_id, period, category, amount, currency, created_at, updated_at)
     select item.budget_id, $1::text, (select id from profile), $14, item.category, item.amount::numeric, $15, $6::timestamptz, $6::timestamptz
       from unnest($16::text[], $17::text[], $18::text[]) as item(budget_id, category, amount)
      where exists (select 1 from profile)
     on conflict (owner_id, period, category, currency) do nothing`,
    [
      ownerId, bracket, answers.incomeAmount, answers.moneyPlaces, answers.investChoice, stamp,
      morning.enabled, minute(morning.time), afternoon.enabled, minute(afternoon.time), evening.enabled, minute(evening.time),
      answers.reminderStrength, period, currency,
      budgets.map(() => randomUUID()), budgets.map((item) => item.category), budgets.map((item) => item.amount),
    ],
  );
  return { budgets: budgets.map((item) => ({ ...item, currency })) };
}
