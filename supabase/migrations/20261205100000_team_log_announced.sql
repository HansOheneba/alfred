-- Additive. The suspend migration redefined the team log's kinds without
-- 'announced', so on a database built in order the announcements log line
-- would be refused. This puts every kind back in one list.
alter table public.team_log drop constraint if exists team_log_kind_check;
alter table public.team_log add constraint team_log_kind_check check (kind in (
  'let_in', 'took_back', 'sent_again', 'feedback_status', 'feedback_note', 'changed_limit',
  'let_in_many', 'declined', 'declined_many', 'invited', 'feedback_emailed', 'reminded', 'deleted_account',
  'suspended_account', 'unsuspended_account', 'announced'
));
