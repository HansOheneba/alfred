-- One payment, budget or goal can now be up to 999,999,999,999.99, as an
-- income in onboarding already could. Money in naira, rupiah or shillings
-- reached the old 9,999,999.99 cap. Widening numeric(12,2) to numeric(14,2)
-- keeps the scale, so Postgres changes no stored rows.

alter table public.transactions alter column amount type numeric(14, 2);
alter table public.budgets alter column amount type numeric(14, 2);
alter table public.savings_goals alter column target_amount type numeric(14, 2);
alter table public.savings_goals alter column current_amount type numeric(14, 2);
alter table public.loans alter column amount type numeric(14, 2);
alter table public.bank_messages alter column amount type numeric(14, 2);
alter table public.bank_messages alter column fee type numeric(14, 2);

alter table public.transactions drop constraint transactions_amount_check;
alter table public.transactions add constraint transactions_amount_check
  check ((amount > 0 or (type = 'expense' and amount < 0)) and abs(amount) <= 999999999999.99);

alter table public.budgets drop constraint budgets_amount_check;
alter table public.budgets add constraint budgets_amount_check
  check (amount >= 0 and amount <= 999999999999.99);

alter table public.savings_goals drop constraint savings_goals_target_amount_check;
alter table public.savings_goals add constraint savings_goals_target_amount_check
  check (target_amount >= 0 and target_amount <= 999999999999.99);

alter table public.savings_goals drop constraint savings_goals_current_amount_check;
alter table public.savings_goals add constraint savings_goals_current_amount_check
  check (current_amount >= 0 and current_amount <= 999999999999.99);
