-- Additive. A team post is an announcement (a title and a message) or a What's new (a title and
-- a list of updates, each an icon, a heading and one line). Every What's new post also shows on
-- the What's new page in Settings.
alter table public.team_announcements add column if not exists kind text not null default 'announcement';
alter table public.team_announcements add column if not exists updates jsonb not null default '[]'::jsonb;
alter table public.team_announcements drop constraint if exists team_announcements_kind_check;
alter table public.team_announcements add constraint team_announcements_kind_check check (kind in ('announcement', 'whats_new'));
create index if not exists team_announcements_whats_new_idx on public.team_announcements (created_at desc) where kind = 'whats_new';
-- A What's new's body is its updates as text (eight at most, a heading and a line each), so it
-- may run longer than an announcement's message.
alter table public.team_announcements drop constraint if exists team_announcements_body_check;
alter table public.team_announcements add constraint team_announcements_body_check
  check (length(btrim(body)) between 1 and case when kind = 'whats_new' then 2000 else 400 end);
