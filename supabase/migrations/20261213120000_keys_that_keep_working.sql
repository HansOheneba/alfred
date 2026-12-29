-- Copy my key used to replace the key outright, so a shortcut already on the phone stopped working with no
-- sign of it. Earlier keys now stay valid until texts are turned off or unlinked: the newest few are kept here.
create table if not exists public.ingest_token_history (
  token_hash text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  retired_at timestamptz not null default now()
);
create index if not exists ingest_token_history_owner on public.ingest_token_history (owner_id, retired_at desc);
alter table public.ingest_token_history enable row level security;
revoke all on public.ingest_token_history from public, anon, authenticated;

-- The shortcut sends who it is for (a hash, never the id), so a text it sends with a key Alfred doesn't know
-- can still be put down to the right person: the app then says the phone tried and why it was turned away.
alter table public.ingest_tokens add column if not exists account text;
alter table public.ingest_tokens add column if not exists last_rejected_at timestamptz;
alter table public.ingest_tokens add column if not exists last_rejected_reason text;
create index if not exists ingest_tokens_account on public.ingest_tokens (account);
