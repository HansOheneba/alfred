-- Additive. "Something new": a one-time note about a feature, for people who
-- finished onboarding before it existed. One row per person and announcement.
-- The row is written when Home first shows it (the pop-up, plus Alfred's
-- message in Chat), so it never shows twice. The answer, from either place,
-- closes both. 'onboarding' means onboarding already showed the feature.
create table if not exists public.announcements (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  announcement text not null check (announcement ~ '^[a-z][a-z-]{1,40}$'),
  seen_at timestamptz not null default now(),
  answer text check (answer in ('set_up', 'not_now', 'onboarding')),
  answered_at timestamptz,
  check ((answer is null) = (answered_at is null)),
  primary key (owner_id, announcement)
);

alter table public.announcements enable row level security;
revoke all on table public.announcements from public, anon, authenticated;
