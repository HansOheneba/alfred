-- Letting people in from the waitlist. Each email gets its own random link
-- token for the team's "Let them in" button, and invited_at records when the
-- team sent the invite. An invited email may create an account; the row is
-- removed once that account exists.

alter table public.waitlist
  add column if not exists invite_token text not null
    default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  add column if not exists invited_at timestamptz;

create unique index if not exists waitlist_invite_token_key on public.waitlist (invite_token);
