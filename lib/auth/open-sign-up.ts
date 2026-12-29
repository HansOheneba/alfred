import type { SupabaseSettings } from "@/lib/config";
import { query } from "@/lib/supabase/connection";

export function openSignUpOn(value = process.env.ALFRED_OPEN_SIGN_UP): boolean {
  return value?.trim().toLowerCase() === "on";
}

export const TICKETS_READY_SQL = "select to_regclass('public.sign_up_tickets') is not null as ready";

export async function signUpOpen(settings: SupabaseSettings): Promise<boolean> {
  return openSignUpOn() && (await query<{ ready: boolean }>(settings, TICKETS_READY_SQL))[0]?.ready === true;
}

const LEAVE_TICKET = `with expired as (delete from public.sign_up_tickets where expires_at < now() and email <> $1)
  insert into public.sign_up_tickets (email, expires_at) values ($1, now() + interval '2 minutes')
  on conflict (email) do update set expires_at = excluded.expires_at`;

export async function leaveSignUpTicket(settings: SupabaseSettings, email: string): Promise<void> {
  await query(settings, LEAVE_TICKET, [email]);
}

export const NAME_UNCONFIRMED = `update public.profiles p set preferred_name = $2
  from auth.users u where u.id = p.id and lower(u.email) = $1 and u.email_confirmed_at is null`;
