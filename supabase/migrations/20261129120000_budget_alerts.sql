-- Additive. Budget alerts: one notification when a budget is nearly used up
-- (80%) and one when it goes over, per budget, which is per month. On unless
-- people switch it off in Settings.
alter table public.reminder_preferences
  add column if not exists budget_alerts boolean not null default true;

-- Each alert is claimed once per budget, kind and channel, so overlapping
-- schedulers never double-send.
create table if not exists public.budget_alert_sends (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  budget_id text not null,
  kind text not null check (kind in ('nearly', 'over')),
  channel text not null check (channel in ('push', 'telegram')),
  created_at timestamptz not null default now(),
  unique (budget_id, kind, channel)
);

create index if not exists budget_alert_sends_owner_idx
  on public.budget_alert_sends (owner_id);

alter table public.budget_alert_sends enable row level security;
revoke all on table public.budget_alert_sends from public, anon, authenticated;
