-- Additive. The team's announcements from the back office: a title and a
-- message sent to everyone's phones, iPhones, Android phones or one person,
-- each also put into the chat of the people it reached.

-- Subscriptions made before this have no browser on record. A best guess from
-- what the person's own feedback says about their phone, or an iPhone Shortcut
-- that has sent Alfred a text; anything still unsure stays 'other'.
update public.push_subscriptions s set platform = 'iphone'
where s.platform = 'other'
  and s.subscription->>'endpoint' ~ '^https://[a-z0-9.-]+\.push\.apple\.com/'
  and (exists (select 1 from public.feedback f where f.owner_id = s.owner_id and f.user_agent ~ '(iPhone|iPod)')
    or exists (select 1 from public.bank_messages b where b.owner_id = s.owner_id and b.channel = 'shortcut'));
update public.push_subscriptions s set platform = 'android'
where s.platform = 'other'
  and s.subscription->>'endpoint' ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)/'
  and exists (select 1 from public.feedback f where f.owner_id = s.owner_id and f.user_agent ~ 'Android' and f.user_agent ~ 'Mobile');

-- One row per send. sent_by is a live team member; staging has no such
-- profile, so it isn't a reference. Counts are written once the send is done.
create table if not exists public.team_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 80),
  body text not null check (length(btrim(body)) between 1 and 400),
  audience text not null check (audience in ('everyone', 'iphone', 'android', 'person')),
  target_owner_id uuid references public.profiles (id) on delete set null,
  target_email text check (length(target_email) <= 320),
  check ((audience = 'person') = (target_email is not null)),
  sent_by uuid not null,
  people integer not null default 0 check (people >= 0),
  phones integer not null default 0 check (phones >= 0),
  delivered integer not null default 0 check (delivered >= 0 and delivered <= phones),
  created_at timestamptz not null default now()
);
create index if not exists team_announcements_created on public.team_announcements (created_at desc);

alter table public.team_announcements enable row level security;
revoke all on table public.team_announcements from public, anon, authenticated;

-- The team log takes a line for "sent the announcement …".
alter table public.team_log drop constraint if exists team_log_kind_check;
alter table public.team_log add constraint team_log_kind_check check (kind in (
  'let_in', 'took_back', 'sent_again', 'feedback_status', 'feedback_note', 'changed_limit',
  'let_in_many', 'declined', 'declined_many', 'invited', 'feedback_emailed', 'reminded', 'deleted_account',
  'announced'
));
