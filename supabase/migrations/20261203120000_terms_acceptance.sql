-- Who agreed to the Terms and Privacy, which version, and when. The Create
-- account screen says "By continuing, you agree to the Terms and Privacy", and
-- every new account is made by this trigger, so it records the agreement as the
-- profile is made. The version is the "Last updated" date on /terms and
-- /privacy (LEGAL_VERSION in app/beta/legal.tsx); when that date changes, a new
-- migration changes it here too. Accounts made before this have no record.

alter table public.profiles add column if not exists terms_version text;
alter table public.profiles add column if not exists terms_accepted_at timestamptz;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, preferred_name, terms_version, terms_accepted_at)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'preferred_name', ''), '2026-12-03', now())
  on conflict (id) do nothing;
  insert into public.telegram_accounts (owner_id)
  values (new.id)
  on conflict (owner_id) do nothing;
  insert into public.conversations (owner_id)
  values (new.id)
  on conflict (owner_id) do nothing;
  insert into public.reminder_preferences (owner_id)
  values (new.id)
  on conflict (owner_id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
