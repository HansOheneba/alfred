-- Invite-only, enforced by the database. Every way of creating a sign-in user
-- (the sign-in form, Supabase's own sign-up endpoint, Google) goes through
-- Supabase's auth service and ends in an insert into auth.users, so this check
-- closes them all: a new user needs an email the team let in from the waitlist.
-- Only the database owner itself (migrations, maintenance, tests) may add a user
-- directly; every other login, the auth service included, must pass the check.
-- People who already have an account are untouched. The existing profile trigger
-- (handle_new_user) stays: it now only ever runs for invited people.

create or replace function public.require_invite_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if session_user = 'postgres' then
    return new;
  end if;
  if new.email is null or not exists (
    select 1 from public.waitlist w
    where w.email = lower(new.email) and w.invited_at is not null
  ) then
    raise exception 'Alfred is invite-only' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.require_invite_for_new_user() from public, anon, authenticated;

drop trigger if exists require_invite_for_new_user on auth.users;
create trigger require_invite_for_new_user
  before insert on auth.users
  for each row
  execute function public.require_invite_for_new_user();

-- The browser reads its own profile and reminder times but never writes them:
-- every change goes through the app, which converts amounts when the currency
-- changes and keeps text to sensible lengths.
drop policy if exists profiles_update on public.profiles;
drop policy if exists reminder_preferences_update on public.reminder_preferences;
revoke insert, update, delete, truncate, references, trigger on table public.profiles from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.reminder_preferences from anon, authenticated;

-- These tables never had browser rules, so nothing could be written through
-- them, but the write permissions were still granted. Take them away too.
do $$
declare
  name text;
begin
  foreach name in array array['bills', 'investments', 'investment_holdings', 'investment_values', 'investment_contributions', 'market_prices'] loop
    if to_regclass('public.' || name) is not null then
      execute format('revoke insert, update, delete, truncate, references, trigger on table public.%I from anon, authenticated', name);
    end if;
  end loop;
end;
$$;

alter table public.profiles drop constraint if exists profiles_financial_goals_length;
alter table public.profiles add constraint profiles_financial_goals_length check (char_length(financial_goals) <= 2000);
alter table public.profiles drop constraint if exists profiles_preferred_name_length;
alter table public.profiles add constraint profiles_preferred_name_length check (char_length(preferred_name) <= 80);

-- Changing the sign-in email first needs a code from the current inbox, so a
-- borrowed or left-open session alone can't move the account. One waiting
-- request per person; only the server reads or writes it.
create table if not exists public.email_change_requests (
  owner_id uuid primary key references public.profiles (id) on delete cascade,
  new_email text not null check (new_email = lower(new_email) and char_length(new_email) between 3 and 320),
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.email_change_requests enable row level security;
revoke all on table public.email_change_requests from public, anon, authenticated;
