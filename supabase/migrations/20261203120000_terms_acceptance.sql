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
