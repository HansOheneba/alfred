-- Additive. Where Show me under a team announcement opens: one of a fixed set of
-- Alfred pages, or nothing. The address itself is never stored.
alter table public.team_announcements add column if not exists show_me text;
alter table public.team_announcements drop constraint if exists team_announcements_show_me_check;
alter table public.team_announcements add constraint team_announcements_show_me_check
  check (show_me is null or show_me in ('automated-logging', 'budgets', 'activity', 'settings'));
