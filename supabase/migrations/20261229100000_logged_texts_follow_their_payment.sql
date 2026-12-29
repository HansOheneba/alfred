-- A payment text is logged when it arrives and stays 'needs_label' until the person
-- says what it was for. The payment can also be changed, removed or put back outside
-- that question, so its text follows: a category answers it, removing the payment
-- closes it, and putting the payment back opens it again.
create or replace function public.alfred_text_follows_payment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  unanswered boolean := new.category in ('Money in', 'Money out');
begin
  if new.status = 'deleted' and old.status = 'active' then
    update public.bank_messages set status = 'skipped'
      where owner_id = new.owner_id and transaction_id = new.transaction_id and status = 'needs_label';
  elsif new.status = 'active' and old.status = 'deleted' then
    update public.bank_messages set status = case when unanswered then 'needs_label' else 'recorded' end
      where owner_id = new.owner_id and transaction_id = new.transaction_id and status = 'skipped';
  elsif new.status = 'active' and not unanswered then
    update public.bank_messages set status = 'recorded'
      where owner_id = new.owner_id and transaction_id = new.transaction_id and status = 'needs_label';
  end if;
  return null;
end;
$$;

revoke all on function public.alfred_text_follows_payment() from public, anon, authenticated;

drop trigger if exists text_follows_payment on public.transactions;
create trigger text_follows_payment
  after update on public.transactions
  for each row
  when (old.status is distinct from new.status or old.category is distinct from new.category)
  execute function public.alfred_text_follows_payment();
