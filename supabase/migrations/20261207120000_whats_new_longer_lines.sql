-- A What's new's lines may now run to 280 characters, so its body (the updates as text) may reach 3000.
alter table public.team_announcements drop constraint if exists team_announcements_body_check;
alter table public.team_announcements add constraint team_announcements_body_check
  check (length(btrim(body)) between 1 and case when kind = 'whats_new' then 3000 else 400 end);
