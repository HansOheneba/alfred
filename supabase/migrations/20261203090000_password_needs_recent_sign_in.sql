-- Setting or changing a password needs a recent sign-in. Alfred's server checks
-- that (a sign-in in the last 10 minutes, or a fresh code from the person's own
-- inbox) and then opens a one-minute window here before it saves the password.
-- Any other password change, such as a browser calling Supabase directly with a
-- borrowed or left-open session, finds no window and is refused by the database.
-- Only the database owner (migrations, maintenance, tests) skips the check.

create table if not exists public.password_changes (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  code_hash text,
  attempts integer not null default 0,
  code_expires_at timestamptz,
  allowed_until timestamptz,
  created_at timestamptz not null default now()
);

alter table public.password_changes enable row level security;
revoke all on table public.password_changes from public, anon, authenticated;

create or replace function public.require_recent_sign_in_for_password()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if session_user = 'postgres' or new.encrypted_password is not distinct from old.encrypted_password then
    return new;
  end if;
  delete from public.password_changes p
  where p.owner_id = new.id and p.allowed_until > now();
  if not found then
    raise exception 'A password change needs a recent sign-in' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.require_recent_sign_in_for_password() from public, anon, authenticated;

-- Supabase's auth.users always has encrypted_password; the small stand-in
-- databases some tests build don't, and get no trigger.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password'
  ) then
    drop trigger if exists require_recent_sign_in_for_password on auth.users;
    create trigger require_recent_sign_in_for_password
      before update of encrypted_password on auth.users
      for each row
      execute function public.require_recent_sign_in_for_password();
  end if;
end;
$$;
