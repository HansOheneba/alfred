-- The closed-beta waitlist from the website (/beta). One row per email, kept
-- in lower case so the same person can't join twice with different casing.
-- Only the server writes here, through the database connection; the browser
-- roles get no access at all.

create table if not exists public.waitlist (
  email text primary key check (email = lower(email) and length(email) between 3 and 320),
  created_at timestamptz not null default now()
);

alter table public.waitlist enable row level security;

revoke all on table public.waitlist from public, anon, authenticated;
