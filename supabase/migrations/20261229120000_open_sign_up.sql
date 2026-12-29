-- Open sign-up. The ALFRED_OPEN_SIGN_UP setting on the server is the only
-- switch. When it is on, the server leaves a two-minute ticket for an email just
-- before it creates that account, and the check below accepts a ticket as well
-- as an invite. With the setting off no tickets are written, so the database is
-- closed too: the two can't disagree. Calling Supabase's own sign-up directly
-- still fails, open or not, because only the server can write a ticket.

create table if not exists public.sign_up_tickets (
  email text primary key check (email = lower(email) and char_length(email) between 3 and 320),
  expires_at timestamptz not null
);

alter table public.sign_up_tickets enable row level security;
revoke all on table public.sign_up_tickets from public, anon, authenticated;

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
  if new.email is not null and exists (
    select 1 from public.waitlist w
    where w.email = lower(new.email) and w.invited_at is not null
  ) then
    return new;
  end if;
  delete from public.sign_up_tickets t
  where t.email = lower(new.email) and t.expires_at > now();
  if not found then
    raise exception 'Alfred is invite-only' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.require_invite_for_new_user() from public, anon, authenticated;
