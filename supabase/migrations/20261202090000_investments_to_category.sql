-- Investments become a category. There is no separate investment tracking any more: money put into
-- an investment is an ordinary payment under the Investment category, and money taken out is money in.
-- This copies what people already recorded into their payments, so nobody's history goes missing.
-- The investment tables stay as they are; nothing is deleted. Safe to run more than once: every row
-- it adds carries the id of the record it came from.

-- Money put in (amount > 0) or taken out (amount < 0), each on the day it moved.
insert into public.transactions (
  transaction_id, created_at, transaction_date, user_id, owner_id, type, amount, currency, category,
  description, payment_method, notes, status, updated_at, source_update_id
)
select gen_random_uuid(), c.created_at, c.occurred_on, c.owner_id::text, c.owner_id,
       case when c.amount > 0 then 'expense' else 'income' end,
       abs(c.amount), c.currency,
       case when c.amount > 0 then 'Investment' else 'Other' end,
       left(case when c.amount > 0 then i.name else 'From ' || i.name end, 200),
       '', left(c.note, 200), 'active', now(), 'investment-contribution:' || c.id
  from public.investment_contributions c
  join public.investments i on i.id = c.investment_id
 where abs(c.amount) <= 999999999999.99
   and not exists (
     select 1 from public.transactions t
      where t.owner_id = c.owner_id and t.source_update_id = 'investment-contribution:' || c.id
   );

-- What was already in an investment when it was first recorded: one payment on the day it started.
-- A fixed-income principal counts only when no separate amounts were recorded for it.
insert into public.transactions (
  transaction_id, created_at, transaction_date, user_id, owner_id, type, amount, currency, category,
  description, payment_method, notes, status, updated_at, source_update_id
)
select gen_random_uuid(), i.created_at, coalesce(i.started_on, i.created_at::date), i.owner_id::text, i.owner_id,
       'expense', start.amount, i.currency, 'Investment', left(i.name, 200), '', '', 'active', now(), 'investment:' || i.id
  from public.investments i
 cross join lateral (
   select case
            when i.invested_before > 0 then i.invested_before
            when i.principal is not null and not exists (select 1 from public.investment_contributions c where c.investment_id = i.id) then i.principal
          end as amount
 ) start
 where start.amount is not null and start.amount <= 999999999999.99
   and not exists (
     select 1 from public.transactions t
      where t.owner_id = i.owner_id and t.source_update_id = 'investment:' || i.id
   );
