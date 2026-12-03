-- Additive. Back office round two: declining people on the waitlist, and
-- emailing people when the team has seen or fixed what they reported. Each
-- "email sent" time is set before the email goes, so an email goes at most
-- once however often a button is pressed or an action retried.

alter table public.waitlist
  add column if not exists declined_at timestamptz,
  add column if not exists declined_email_sent_at timestamptz;

alter table public.feedback
  add column if not exists seen_email_sent_at timestamptz,
  add column if not exists fixed_email_sent_at timestamptz;

-- The new kinds of line the team log takes.
alter table public.team_log drop constraint if exists team_log_kind_check;
alter table public.team_log add constraint team_log_kind_check check (kind in (
  'let_in', 'took_back', 'sent_again', 'feedback_status', 'feedback_note', 'changed_limit',
  'let_in_many', 'declined', 'declined_many', 'invited', 'feedback_emailed'
));
