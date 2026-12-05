-- Additive. An announcement can go to several chosen people, kept by email.
-- Sends to one person before this keep their email in target_email.
alter table public.team_announcements add column if not exists target_emails text[];
update public.team_announcements set target_emails = array[target_email]
  where audience = 'person' and target_email is not null and target_emails is null;
alter table public.team_announcements drop constraint if exists team_announcements_check;
alter table public.team_announcements drop constraint if exists team_announcements_people_target_check;
alter table public.team_announcements add constraint team_announcements_people_target_check
  check ((audience = 'person') = (coalesce(cardinality(target_emails), 0) > 0));
