-- The back office has its own sign-in, apart from Alfred accounts: a team member
-- asks for a code by email, and the device then keeps a pass for months.
-- Only hashes are stored. Nobody but the server's own connection can read either table.

create table if not exists public.team_sign_in_codes (
  profile_id uuid primary key references public.team_members(profile_id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  sent_at timestamptz not null default now()
);

create table if not exists public.team_passes (
  token_hash text primary key,
  profile_id uuid not null references public.team_members(profile_id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create index if not exists team_passes_profile_idx on public.team_passes (profile_id);

alter table public.team_sign_in_codes enable row level security;
alter table public.team_passes enable row level security;
revoke all on table public.team_sign_in_codes, public.team_passes from public, anon, authenticated;
