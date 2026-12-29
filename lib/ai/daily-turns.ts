import type { SupabaseSettings } from "@/lib/config";
import { readDailyTurnLimits } from "@/lib/env";
import { DailyLimitError } from "@/lib/errors";
import { zonedYmd } from "@/lib/finance/dates";
import { DbRateLimiter } from "@/lib/security/db-rate-limit";
import { query } from "@/lib/supabase/connection";

const DAY_MS = 24 * 60 * 60 * 1000;
const NEW_ACCOUNT_MS = 30 * DAY_MS;

export type TurnPass = (ownerId: string | null) => Promise<void>;

export function turnPass(settings: SupabaseSettings, now: () => Date = () => new Date()): TurnPass {
  let taken: Promise<void> | null = null;
  return async (ownerId) => {
    if (ownerId) await (taken ??= takeTurn(settings, ownerId, now()));
  };
}

const PERSON = `select p.created_at, exists (
    select 1 from auth.users u join public.waitlist w on w.email = lower(u.email) where u.id = p.id and w.invited_at is not null
  ) as invited from public.profiles p where p.id = $1::uuid`;

async function takeTurn(settings: SupabaseSettings, ownerId: string, now: Date): Promise<void> {
  const limits = readDailyTurnLimits();
  // One clock for everyone: a day in the person's own timezone could be restarted by changing it.
  const day = zonedYmd(now, "UTC");
  const [person] = await query<{ created_at: Date | string; invited: boolean }>(settings, PERSON, [ownerId]);
  const used = (bucket: string, limit: number) => new DbRateLimiter(settings, limit, 2 * DAY_MS).allow(bucket, now.getTime());
  if (!(await used(`turns:${ownerId}:${day}`, limits.perPerson))) throw new DailyLimitError("person");
  const isNew = !person?.invited && (!person || now.getTime() - new Date(person.created_at).getTime() < NEW_ACCOUNT_MS);
  if (isNew && !(await used(`turns:new-accounts:${day}`, limits.newAccounts))) throw new DailyLimitError("new-accounts");
  if (!(await used(`turns:everyone:${day}`, limits.everyone))) throw new DailyLimitError("everyone");
}
