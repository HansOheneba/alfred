-- The Privacy Policy and Terms were rewritten and name who runs Alfred, so new
-- accounts record the version they agreed to. Nothing else here changes.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, preferred_name, terms_version, terms_accepted_at)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'preferred_name', ''), '2027-01-01', now())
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
  -- Read through jsonb so a users table without an email column (test databases) still works.
  update public.waitlist set account_created_at = now()
  where email = lower(to_jsonb(new) ->> 'email') and account_created_at is null;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
