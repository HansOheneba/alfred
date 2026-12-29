import type { SupabaseSettings } from "@/lib/config";
import { DEFAULT_TIMEZONE } from "@/lib/config";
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

async function takeTurn(settings: SupabaseSettings, ownerId: string, now: Date): Promise<void> {
  const limits = readDailyTurnLimits();
  const [person] = await query<{ timezone: string; created_at: Date | string }>(settings, "select timezone, created_at from public.profiles where id = $1::uuid", [ownerId]);
  const used = (bucket: string, limit: number) => new DbRateLimiter(settings, limit, 2 * DAY_MS).allow(bucket, now.getTime());
  if (!(await used(`turns:${ownerId}:${zonedYmd(now, person?.timezone ?? DEFAULT_TIMEZONE)}`, limits.perPerson))) throw new DailyLimitError("person");
  const isNew = !person || now.getTime() - new Date(person.created_at).getTime() < NEW_ACCOUNT_MS;
  if (isNew && !(await used(`turns:new-accounts:${zonedYmd(now, "UTC")}`, limits.newAccounts))) throw new DailyLimitError("new-accounts");
}
