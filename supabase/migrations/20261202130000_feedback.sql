-- "Help and feedback" in Settings: what a beta tester saw, in their words, with
-- up to three screenshots. The server writes rows through the database
-- connection; a signed-in person can read only their own. Screenshots live in a
-- private Storage bucket under <owner>/<feedback id>/, and only the server
-- (service role) can read or write them, so nothing there is ever public.

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text check (kind in ('broke', 'confusing', 'idea')),
  body text not null check (length(btrim(body)) between 1 and 4000),
  screenshots text[] not null default '{}' check (cardinality(screenshots) <= 3),
  user_agent text check (length(user_agent) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists feedback_owner_created_idx
  on public.feedback (owner_id, created_at desc);
create index if not exists feedback_created_idx
  on public.feedback (created_at desc);

alter table public.feedback enable row level security;
revoke all on table public.feedback from public, anon, authenticated;
grant select on table public.feedback to authenticated;
drop policy if exists feedback_select_own on public.feedback;
create policy feedback_select_own on public.feedback
  for select to authenticated using (owner_id = auth.uid());

-- Private bucket: no public URL, JPEG only (the app shrinks every picture to a
-- JPEG before sending), 1.4 MB each. No storage.objects policies, so the browser
-- roles can't list, read or write anything in it. Plain Postgres (the test
-- databases) has no Storage, so the bucket is only made where Storage exists.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('feedback', 'feedback', false, 1400000, array['image/jpeg'])
    on conflict (id) do update
      set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  end if;
end
$$;
