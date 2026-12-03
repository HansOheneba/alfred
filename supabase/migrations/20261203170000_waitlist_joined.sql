-- The database makes the profile the moment a sign-in user is created, so the
-- app's own "first visit" step never runs and never marked the waitlist row as
-- joined. Mark it here, in the same step, and catch up anyone already in.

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
  update public.waitlist set account_created_at = now()
  where email = lower(new.email) and account_created_at is null;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

update public.waitlist w set account_created_at = u.created_at
from auth.users u
where w.email = lower(u.email) and w.account_created_at is null;
