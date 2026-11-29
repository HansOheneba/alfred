-- Additive. Check-ins that keep coming back until people log or say there was
-- nothing to log. Each send is claimed once per owner, day, check-in, round and
-- channel, so overlapping schedulers never double-send.
create table if not exists public.checkin_sends (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  local_date date not null,
  slot text not null check (slot in ('morning', 'commute', 'evening')),
  round smallint not null check (round between 0 and 23),
  channel text not null check (channel in ('push', 'telegram')),
  created_at timestamptz not null default now(),
  unique (owner_id, local_date, slot, round, channel)
);

create index if not exists checkin_sends_owner_day_idx
  on public.checkin_sends (owner_id, local_date);

-- "Nothing to log": answers one check-in. Later ones that day still come.
create table if not exists public.checkin_nothing_logged (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  local_date date not null,
  slot text not null check (slot in ('morning', 'commute', 'evening')),
  created_at timestamptz not null default now(),
  primary key (owner_id, local_date, slot)
);

alter table public.checkin_sends enable row level security;
alter table public.checkin_nothing_logged enable row level security;
revoke all on table public.checkin_sends from public, anon, authenticated;
revoke all on table public.checkin_nothing_logged from public, anon, authenticated;
