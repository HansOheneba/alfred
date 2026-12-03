-- Additive. The team's back office (/team): who came in from the waitlist and
-- when, what the team did with each piece of feedback, a log of who on the team
-- did what, and a record of every Claude call so the team can see what Alfred
-- costs. Every table here is server-only: the browser roles get no access.

-- A waitlist row now stays when its account is made, so the team can see who joined.
alter table public.waitlist
  add column if not exists account_created_at timestamptz;

alter table public.feedback
  add column if not exists status text not null default 'new' check (status in ('new', 'seen', 'done')),
  add column if not exists status_changed_at timestamptz;

create table if not exists public.feedback_notes (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.feedback (id) on delete cascade,
  -- A team member on the live database. The back office also writes notes on staging's feedback,
  -- where that person has no row, so the id is kept without a reference.
  author_id uuid not null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists feedback_notes_feedback_idx on public.feedback_notes (feedback_id, created_at);

create table if not exists public.team_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.team_members (profile_id) on delete cascade,
  kind text not null check (kind in ('let_in', 'took_back', 'sent_again', 'feedback_status', 'feedback_note', 'changed_limit')),
  -- An email, or the start of a piece of feedback.
  subject text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists team_log_created_idx on public.team_log (created_at desc);

-- One row per Claude call: tokens and how it went, never what was said.
create table if not exists public.model_calls (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles (id) on delete set null,
  purpose text not null check (purpose in ('chat', 'bank_text', 'screenshot', 'voice')),
  model text not null check (char_length(model) <= 64),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  outcome text not null check (outcome in ('ok', 'timeout', 'rate_limit', 'account', 'unavailable', 'invalid')),
  created_at timestamptz not null default now()
);
create index if not exists model_calls_created_idx on public.model_calls (created_at desc);

-- The team's own settings: a single row.
create table if not exists public.team_settings (
  id boolean primary key default true check (id),
  monthly_model_limit_usd numeric(10, 2) not null default 20 check (monthly_model_limit_usd >= 0)
);
insert into public.team_settings (id) values (true) on conflict (id) do nothing;

alter table public.feedback_notes enable row level security;
alter table public.team_log enable row level security;
alter table public.model_calls enable row level security;
alter table public.team_settings enable row level security;
revoke all on table public.feedback_notes, public.team_log, public.model_calls, public.team_settings from public, anon, authenticated;
