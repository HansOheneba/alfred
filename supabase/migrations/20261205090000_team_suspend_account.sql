-- Additive. The team log takes a line for suspending an account and for turning it back on.
alter table public.team_log drop constraint if exists team_log_kind_check;
alter table public.team_log add constraint team_log_kind_check check (kind in (
  'let_in', 'took_back', 'sent_again', 'feedback_status', 'feedback_note', 'changed_limit',
  'let_in_many', 'declined', 'declined_many', 'invited', 'feedback_emailed', 'reminded', 'deleted_account',
  'suspended_account', 'unsuspended_account'
));
