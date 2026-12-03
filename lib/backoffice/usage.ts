import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";
import { dayKey, TEAM_TIME_ZONE } from "@/lib/backoffice/dates";
import { callCost, modelFamily, type ModelFamily, type ModelPurpose } from "@/lib/backoffice/model-use";

/**
 * The Usage tab: counts and trends only. These queries never read what anyone
 * wrote (messages.body), amounts, payees or bank text.
 */

export const USAGE_RANGES = ["7d", "30d", "all"] as const;
export type UsageRange = (typeof USAGE_RANGES)[number];
export const RANGE_LABEL: Record<UsageRange, string> = { "7d": "7 days", "30d": "30 days", all: "All time" };

/** From the query string; anything else is the last 30 days. */
export function parseUsageRange(value: unknown): UsageRange {
  return (USAGE_RANGES as readonly unknown[]).includes(value) ? (value as UsageRange) : "30d";
}

const DAY_MS = 86_400_000;

/** The first day in the range, at midnight in the team's time zone (Accra is UTC all year), or null for all time. */
export function rangeStart(range: UsageRange, now: Date): Date | null {
  if (range === "all") return null;
  const days = range === "7d" ? 7 : 30;
  return new Date(`${dayKey(new Date(now.getTime() - (days - 1) * DAY_MS))}T00:00:00Z`);
}

const monthStart = (now: Date) => new Date(`${dayKey(now).slice(0, 7)}-01T00:00:00Z`);

export type Bar = { label: string; values: number[] };
export type UsageReport = {
  range: UsageRange;
  tiles: { people: number; activeThisWeek: number; messages: number; logged: number };
  /** Web then Telegram, per day (per week for all time). */
  messagesPerDay: Bar[];
  newPeoplePerWeek: Bar[];
  funnel: { label: string; count: number }[];
  readings: { accepted: number; changed: number; undone: number } | null;
  wentWrong: { tooLong: number; busy: number; outOfCredit: number; unreadBankTexts: number; unsentEmails: number };
  people: { id: string; name: string; joined: string; lastActive: string | null; messages: number; logged: number; cost: number }[];
  replies: { turns: number; averageMs: number; askedToCheck: number; refused: number };
  model: {
    limit: number;
    spentThisMonth: number;
    spentInRange: number;
    calls: number;
    carefulShare: number;
    cacheShare: number;
    /** Everyday then careful, per day (per week for all time). */
    spendPerDay: Bar[];
    byPurpose: { purpose: ModelPurpose; cost: number }[];
  };
};

const TZ = `'${TEAM_TIME_ZONE}'`;

export const TILES = `select
  (select count(*) from public.profiles)::int as people,
  (select count(distinct owner_id) from public.messages where role = 'user' and created_at >= now() - interval '7 days')::int as active_week,
  (select count(*) from public.messages where role = 'user' and created_at >= $1::timestamptz)::int as messages,
  (select count(*) from public.transactions where status = 'active' and created_at >= $1::timestamptz)::int as logged`;

export const MESSAGES_PER_BUCKET = `select to_char(date_trunc($2, created_at at time zone ${TZ}), 'YYYY-MM-DD') as bucket, channel, count(*)::int as count
  from public.messages where role = 'user' and created_at >= $1::timestamptz group by 1, 2`;

export const NEW_PEOPLE_PER_WEEK = `select to_char(date_trunc('week', created_at at time zone ${TZ}), 'YYYY-MM-DD') as bucket, count(*)::int as count
  from public.profiles where created_at >= $1::timestamptz group by 1`;

/** Everyone let in from the waitlist, followed to their first week back. */
export const FUNNEL = `with people as (
    select w.invited_at, w.account_created_at, p.id, p.created_at, p.onboarded_at
    from public.waitlist w
    left join auth.users u on lower(u.email) = w.email
    left join public.profiles p on p.id = u.id
  )
  select
    count(*) filter (where invited_at is not null or account_created_at is not null)::int as invited,
    count(*) filter (where account_created_at is not null)::int as made_account,
    count(*) filter (where account_created_at is not null and onboarded_at is not null)::int as finished_setup,
    count(*) filter (where account_created_at is not null and exists (select 1 from public.transactions t where t.user_id = people.id::text))::int as logged_something,
    count(*) filter (where account_created_at is not null and exists (
      select 1 from public.messages m where m.owner_id = people.id and m.role = 'user'
        and m.created_at >= people.created_at + interval '7 days' and m.created_at < people.created_at + interval '14 days'))::int as came_back
  from people`;

export const READINGS = "select kind, count(*)::int as count from public.corrections where created_at >= $1::timestamptz group by kind";

export const WENT_WRONG = `select
  (select count(*) from public.model_calls where outcome = 'timeout' and created_at >= $1::timestamptz)::int as too_long,
  (select count(*) from public.model_calls where outcome = 'rate_limit' and created_at >= $1::timestamptz)::int as busy,
  (select count(*) from public.model_calls where outcome = 'account' and created_at >= $1::timestamptz)::int as out_of_credit,
  (select count(*) from public.bank_messages where status = 'needs_label' and created_at >= $1::timestamptz)::int as unread_bank_texts,
  (select count(*) from public.team_log where kind in ('let_in', 'sent_again') and detail ->> 'emailed' = 'false' and created_at >= $1::timestamptz)::int as unsent_emails`;

export const PEOPLE = `select p.id::text, p.preferred_name as name, p.created_at as joined,
    (select max(m.created_at) from public.messages m where m.owner_id = p.id and m.role = 'user') as last_active,
    (select count(*) from public.messages m where m.owner_id = p.id and m.role = 'user' and m.created_at >= $1::timestamptz)::int as messages,
    (select count(*) from public.transactions t where t.user_id = p.id::text and t.status = 'active' and t.created_at >= $1::timestamptz)::int as logged
  from public.profiles p
  order by messages desc, p.created_at desc`;

export const REPLIES = `select count(*)::int as turns, coalesce(avg(latency_ms), 0)::float8 as average_ms,
    coalesce(avg(proposed::int), 0)::float8 as asked, coalesce(avg(refused::int), 0)::float8 as refused
  from public.turn_traces where created_at >= $1::timestamptz`;

/** Token totals by day, model, purpose and person; cost is worked out from them, never stored. */
export const MODEL_TOTALS = `select to_char(created_at at time zone ${TZ}, 'YYYY-MM-DD') as day, model, purpose, owner_id::text,
    count(*)::int as calls,
    sum(input_tokens)::float8 as input, sum(output_tokens)::float8 as output,
    sum(cache_write_tokens)::float8 as cache_write, sum(cache_read_tokens)::float8 as cache_read
  from public.model_calls where created_at >= $1::timestamptz group by 1, 2, 3, 4`;

export const MONTHLY_LIMIT = "select monthly_model_limit_usd::float8 as usd from public.team_settings where id";

type ModelRow = { day: string; model: string; purpose: ModelPurpose; owner_id: string | null; calls: number; input: number; output: number; cache_write: number; cache_read: number };

/** Every bucket from start to now, so empty days show as gaps rather than disappearing. */
function buckets(start: Date, now: Date, unit: "day" | "week"): string[] {
  const keys: string[] = [];
  let at = new Date(`${dayKey(start)}T00:00:00Z`);
  if (unit === "week") at = new Date(at.getTime() - ((at.getUTCDay() + 6) % 7) * DAY_MS);
  const step = unit === "week" ? 7 * DAY_MS : DAY_MS;
  for (; at.getTime() <= now.getTime(); at = new Date(at.getTime() + step)) keys.push(dayKey(at));
  return keys;
}

const weekOf = (key: string) => {
  const at = new Date(`${key}T00:00:00Z`);
  return dayKey(new Date(at.getTime() - ((at.getUTCDay() + 6) % 7) * DAY_MS));
};

export async function loadUsage(settings: SupabaseSettings, range: UsageRange, now: Date): Promise<UsageReport> {
  const start = rangeStart(range, now);
  const since = start ? start.toISOString() : "-infinity";
  const month = monthStart(now);
  // Model totals cover the range and this month, whichever starts first.
  const modelSince = start && start < month ? start.toISOString() : range === "all" ? "-infinity" : month.toISOString();
  const unit = range === "all" ? "week" : "day";
  const [tiles, perBucket, newPeople, funnel, readings, wrong, people, replies, modelRows, limit] = await Promise.all([
    query<{ people: number; active_week: number; messages: number; logged: number }>(settings, TILES, [since]),
    query<{ bucket: string; channel: "web" | "telegram"; count: number }>(settings, MESSAGES_PER_BUCKET, [since, unit]),
    query<{ bucket: string; count: number }>(settings, NEW_PEOPLE_PER_WEEK, [since]),
    query<{ invited: number; made_account: number; finished_setup: number; logged_something: number; came_back: number }>(settings, FUNNEL),
    query<{ kind: string; count: number }>(settings, READINGS, [since]),
    query<{ too_long: number; busy: number; out_of_credit: number; unread_bank_texts: number; unsent_emails: number }>(settings, WENT_WRONG, [since]),
    query<{ id: string; name: string; joined: Date; last_active: Date | null; messages: number; logged: number }>(settings, PEOPLE, [since]),
    query<{ turns: number; average_ms: number; asked: number; refused: number }>(settings, REPLIES, [since]),
    query<ModelRow>(settings, MODEL_TOTALS, [modelSince]),
    query<{ usd: number }>(settings, MONTHLY_LIMIT),
  ]);

  // All time starts at the first week anything happened.
  const firstKey = [...perBucket.map((row) => row.bucket), ...newPeople.map((row) => row.bucket), ...modelRows.map((row) => row.day)].sort()[0];
  const chartStart = start ?? new Date(`${firstKey ?? dayKey(now)}T00:00:00Z`);
  const chartKeys = buckets(chartStart, now, unit);
  const bucketOf = (day: string) => (unit === "week" ? weekOf(day) : day);

  const messageCounts = new Map<string, [number, number]>();
  for (const row of perBucket) {
    const pair = messageCounts.get(row.bucket) ?? [0, 0];
    pair[row.channel === "web" ? 0 : 1] += row.count;
    messageCounts.set(row.bucket, pair);
  }
  const peopleCounts = new Map(newPeople.map((row) => [row.bucket, row.count]));

  const inRange = (day: string) => !start || day >= dayKey(start);
  const thisMonth = (day: string) => day >= dayKey(month);
  let spentThisMonth = 0, spentInRange = 0, calls = 0, carefulCalls = 0, input = 0, cached = 0;
  const spend = new Map<string, Record<ModelFamily, number>>();
  const byPurpose = new Map<ModelPurpose, number>();
  const byOwner = new Map<string, number>();
  for (const row of modelRows) {
    const cost = callCost(row.model, { input: row.input, output: row.output, cacheWrite: row.cache_write, cacheRead: row.cache_read });
    if (thisMonth(row.day)) spentThisMonth += cost;
    if (!inRange(row.day)) continue;
    spentInRange += cost;
    calls += row.calls;
    const family = modelFamily(row.model);
    if (family === "careful") carefulCalls += row.calls;
    input += row.input + row.cache_write + row.cache_read;
    cached += row.cache_read;
    const key = bucketOf(row.day);
    const day = spend.get(key) ?? { everyday: 0, careful: 0 };
    day[family] += cost;
    spend.set(key, day);
    byPurpose.set(row.purpose, (byPurpose.get(row.purpose) ?? 0) + cost);
    if (row.owner_id) byOwner.set(row.owner_id, (byOwner.get(row.owner_id) ?? 0) + cost);
  }

  const counts = Object.fromEntries(readings.map((row) => [row.kind, row.count])) as Record<string, number>;
  const read = (counts.yes ?? 0) + (counts.edit ?? 0) + (counts.undo ?? 0) + (counts.reject ?? 0);
  const t = tiles[0], w = wrong[0], r = replies[0], f = funnel[0];

  return {
    range,
    tiles: { people: t.people, activeThisWeek: t.active_week, messages: t.messages, logged: t.logged },
    messagesPerDay: chartKeys.map((key) => ({ label: key, values: messageCounts.get(key) ?? [0, 0] })),
    newPeoplePerWeek: buckets(chartStart, now, "week").map((key) => ({ label: key, values: [peopleCounts.get(key) ?? 0] })),
    funnel: [
      { label: "Invited", count: f.invited },
      { label: "Made an account", count: f.made_account },
      { label: "Finished setup", count: f.finished_setup },
      { label: "Logged something", count: f.logged_something },
      { label: "Came back in week two", count: f.came_back },
    ],
    readings: read ? { accepted: (counts.yes ?? 0) / read, changed: (counts.edit ?? 0) / read, undone: ((counts.undo ?? 0) + (counts.reject ?? 0)) / read } : null,
    wentWrong: { tooLong: w.too_long, busy: w.busy, outOfCredit: w.out_of_credit, unreadBankTexts: w.unread_bank_texts, unsentEmails: w.unsent_emails },
    people: people.map((row) => ({
      id: row.id, name: row.name.trim() || "No name yet", joined: row.joined.toISOString(), lastActive: row.last_active?.toISOString() ?? null,
      messages: row.messages, logged: row.logged, cost: byOwner.get(row.id) ?? 0,
    })),
    replies: { turns: r.turns, averageMs: r.average_ms, askedToCheck: r.asked, refused: r.refused },
    model: {
      limit: limit[0]?.usd ?? 20,
      spentThisMonth,
      spentInRange,
      calls,
      carefulShare: calls ? carefulCalls / calls : 0,
      cacheShare: input ? cached / input : 0,
      spendPerDay: chartKeys.map((key) => {
        const day = spend.get(key);
        return { label: key, values: [day?.everyday ?? 0, day?.careful ?? 0] };
      }),
      byPurpose: (["chat", "bank_text", "screenshot", "voice"] as const).map((purpose) => ({ purpose, cost: byPurpose.get(purpose) ?? 0 })),
    },
  };
}
