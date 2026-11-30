import { z } from "zod";

import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { query } from "@/lib/supabase/connection";

/** Today's rates, quoted against the currency asked for. Updated daily, no key needed. */
const RATES_URL = "https://open.er-api.com/v6/latest/";
const ratesSchema = z.object({ result: z.literal("success"), rates: z.record(z.string(), z.number().positive()) });

export type Execute = <T extends Record<string, unknown>>(settings: SupabaseSettings, sql: string, values?: unknown[]) => Promise<T[]>;

/**
 * How much one unit of each source currency is worth in the target, from
 * today's rates. Null when the rates can't be read or one is missing.
 */
export async function ratesInto(target: string, sources: string[], fetchImpl: typeof fetch = fetch): Promise<Record<string, number> | null> {
  const wanted = [...new Set(sources)].filter((code) => code !== target);
  if (!wanted.length) return {};
  try {
    const response = await fetchImpl(`${RATES_URL}${encodeURIComponent(target)}`, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (!response.ok) return null;
    const parsed = ratesSchema.safeParse(await response.json());
    if (!parsed.success) return null;
    const into: Record<string, number> = {};
    // The response says how many of each currency one target unit buys.
    for (const code of wanted) {
      const perTarget = parsed.data.rates[code];
      if (!perTarget) return null;
      into[code] = 1 / perTarget;
    }
    return into;
  } catch (error) {
    logError("currency_rates", error);
    return null;
  }
}

const SOURCES_SQL = `
  select distinct currency from (
    select currency from public.transactions where owner_id = $1::uuid
    union all select currency from public.budgets where owner_id = $1::uuid
    union all select currency from public.savings_goals where owner_id = $1::uuid
    union all select currency from public.bills where owner_id = $1::uuid
    union all select currency from public.loans where owner_id = $1::uuid
    union all select currency from public.profiles where id = $1::uuid and income_amount is not null
  ) money where currency <> $2`;

// One statement, so every table converts together or nothing does.
const CONVERT_SQL = `
  with rate as (select key as currency, value::numeric as rate from jsonb_each_text($3::jsonb)),
  payments as (
    update public.transactions t set amount = greatest(0.01, round(t.amount * r.rate, 2)), currency = $2, updated_at = now()
    from rate r where t.owner_id = $1::uuid and t.currency = r.currency returning 1),
  budgets as (
    update public.budgets b set amount = round(b.amount * r.rate, 2), currency = $2, updated_at = now()
    from rate r where b.owner_id = $1::uuid and b.currency = r.currency returning 1),
  goals as (
    update public.savings_goals g set target_amount = round(g.target_amount * r.rate, 2), current_amount = round(g.current_amount * r.rate, 2), currency = $2, updated_at = now()
    from rate r where g.owner_id = $1::uuid and g.currency = r.currency returning 1),
  bills as (
    update public.bills b set amount = case when b.amount is null then null else greatest(0.01, round(b.amount * r.rate, 2)) end, currency = $2, updated_at = now()
    from rate r where b.owner_id = $1::uuid and b.currency = r.currency returning 1),
  loans as (
    update public.loans l set amount = greatest(0.01, round(l.amount * r.rate, 2)), currency = $2
    from rate r where l.owner_id = $1::uuid and l.currency = r.currency returning 1),
  profile as (
    update public.profiles p set
      income_amount = case when p.income_amount is null or p.currency = $2 then p.income_amount
        else greatest(0.01, round(p.income_amount * (select r.rate from rate r where r.currency = p.currency), 2)) end,
      currency = $2, updated_at = now()
    where p.id = $1::uuid returning 1)
  select (select count(*) from payments)::int as payments, (select count(*) from budgets)::int as budgets,
    (select count(*) from goals)::int as goals, (select count(*) from bills)::int as bills,
    (select count(*) from loans)::int as loans, (select count(*) from profile)::int as profile`;

export type Conversion =
  | { ok: true; converted: number }
  | { ok: false; text: string };

/**
 * Moves everything someone has saved into one currency at today's rates:
 * payments, budgets, goals, bills, loans and their monthly income, then sets
 * the currency. Investments keep their own currency. Nothing changes unless
 * every rate is known and every amount fits.
 */
export async function convertSavedMoney(
  settings: SupabaseSettings,
  ownerId: string,
  target: string,
  options: { fetchImpl?: typeof fetch; execute?: Execute } = {},
): Promise<Conversion> {
  const execute: Execute = options.execute ?? query;
  const sources = (await execute<{ currency: string }>(settings, SOURCES_SQL, [ownerId, target])).map((row) => row.currency);
  if (!sources.length) return { ok: true, converted: 0 };
  const rates = await ratesInto(target, sources, options.fetchImpl);
  if (!rates) return { ok: false, text: `Couldn’t get today’s rate for ${target}. Nothing was changed.` };
  try {
    const [row] = await execute<Record<string, number>>(settings, CONVERT_SQL, [ownerId, target, JSON.stringify(rates)]);
    const converted = row ? Number(row.payments ?? 0) + Number(row.budgets ?? 0) + Number(row.goals ?? 0) + Number(row.bills ?? 0) + Number(row.loans ?? 0) : 0;
    return { ok: true, converted };
  } catch (error) {
    logError("currency_convert", error);
    // A converted amount above what a payment or budget can hold, or two
    // budgets that would merge into one, stops the whole change.
    return { ok: false, text: `Couldn’t move everything into ${target}. Nothing was changed.` };
  }
}
