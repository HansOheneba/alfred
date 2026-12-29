-- Additive. The iPhone app's own notifications. An app phone is a push_subscriptions
-- row whose subscription is {"apns": {...}}, so everything that already sends to a
-- person's devices reaches it. install_id is one copy of the app on one phone.
alter table public.push_subscriptions add column if not exists install_id uuid;
create unique index if not exists push_subscriptions_install on public.push_subscriptions(install_id);

-- Five browsers and five app phones each, and an app phone whose token changed isn't a new one.
create or replace function public.alfred_bound_push_devices() returns trigger language plpgsql set search_path=public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,81655));
  if not exists(select 1 from public.push_subscriptions where (endpoint_hash=new.endpoint_hash or install_id=new.install_id) and owner_id=new.owner_id and (expires_at is null or expires_at>now()))
     and (select count(*) from public.push_subscriptions where owner_id=new.owner_id and (install_id is null)=(new.install_id is null) and (expires_at is null or expires_at>now()))>=5 then
    raise exception using errcode='P0001',message='Remove a notification device before adding another';
  end if;
  return new;
end $$;
revoke all on function public.alfred_bound_push_devices() from public,anon,authenticated;

-- One row per badge someone was told about on their phone.
create table if not exists public.badge_sends (
  message_id uuid primary key references public.messages(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table public.badge_sends enable row level security;
revoke all on table public.badge_sends from public, anon, authenticated;
