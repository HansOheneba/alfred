/**
 * The locks the health check fails without. Invite-only has two: the database
 * trigger that refuses a new sign-in user without a waitlist invite, and
 * Supabase's own "Allow new users to sign up" switch, which must be off so its
 * public sign-up endpoint refuses strangers before they reach the database.
 * Alfred creates invited people itself through the admin API, which that
 * switch doesn't affect. The third is the password rule: the trigger that
 * refuses any password change but the server's own, and the table its codes
 * live in.
 */
export type GateCheck = "on" | "missing" | "unknown";

/** Null when the database has no auth.users (not a Supabase database), otherwise whether the trigger is there and enabled. */
export const INVITE_GATE_SQL = `select case when to_regclass('auth.users') is null then null else exists(
  select 1 from pg_trigger
  where tgrelid = to_regclass('auth.users') and tgname = 'require_invite_for_new_user' and tgenabled in ('O', 'A') and not tgisinternal
) end as ready`;

/** Null when the database has no auth.users, otherwise whether the password trigger fires and its codes table is there. */
export const PASSWORD_RULE_SQL = `select case when to_regclass('auth.users') is null then null else exists(
  select 1 from pg_trigger
  where tgrelid = to_regclass('auth.users') and tgname = 'require_recent_sign_in_for_password' and tgenabled in ('O', 'A') and not tgisinternal
) and to_regclass('public.password_changes') is not null end as ready`;

export async function databaseLock(ready: () => Promise<boolean | null>): Promise<GateCheck> {
  try {
    const result = await ready();
    return result === null ? "unknown" : result ? "on" : "missing";
  } catch {
    return "unknown";
  }
}

/** "on" when Supabase refuses sign-ups from its public endpoint, "missing" when it allows them. */
export async function signUpClosed(url: string | undefined, key: string | undefined, fetcher: typeof fetch = fetch): Promise<GateCheck> {
  if (!url || !key) return "unknown";
  try {
    const response = await fetcher(`${url.replace(/\/+$/, "")}/auth/v1/settings`, { headers: { apikey: key }, cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) return "unknown";
    const settings = (await response.json()) as { disable_signup?: unknown };
    return settings.disable_signup === true ? "on" : settings.disable_signup === false ? "missing" : "unknown";
  } catch {
    return "unknown";
  }
}
