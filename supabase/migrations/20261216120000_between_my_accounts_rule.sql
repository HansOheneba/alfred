-- "Between my accounts" with Always on remembers the payee, so its next text
-- is filed as money moving between the person's own accounts with no question.
alter table public.payee_rules drop constraint if exists payee_rules_kind_check;
alter table public.payee_rules add constraint payee_rules_kind_check check (kind in ('category', 'chip_in', 'investment', 'transfer'));
