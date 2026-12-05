-- Additive. An announcement goes in app (chat card and notifications), by email, or both,
-- and counts the emails sent. show_me is no longer written; it stays until the code that
-- wrote it is gone everywhere.
alter table public.team_announcements add column if not exists channel text not null default 'app';
alter table public.team_announcements add column if not exists emailed integer not null default 0;
alter table public.team_announcements drop constraint if exists team_announcements_channel_check;
alter table public.team_announcements add constraint team_announcements_channel_check check (channel in ('app', 'email', 'both'));

-- Whether someone gets the team's news by email, and the token behind "Stop these emails",
-- which works without signing in. On until they turn it off.
create table if not exists public.email_preferences (
  owner_id uuid primary key references public.profiles (id) on delete cascade,
  news boolean not null default true,
  stop_token uuid not null unique default gen_random_uuid(),
  updated_at timestamptz not null default now()
);
alter table public.email_preferences enable row level security;
revoke all on public.email_preferences from public, anon, authenticated;
