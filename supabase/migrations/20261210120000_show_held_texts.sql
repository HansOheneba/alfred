-- A text held for the other side of a transfer shows in Chat at once, marked Pending,
-- and its notification goes out straight away. The card settles when the hold ends.
create or replace function public.alfred_bank_notice_readiness(
 owner uuid,bank_id uuid,checked_at timestamptz
) returns table(state text,ready_at timestamptz)
language sql stable strict security invoker set search_path=public,pg_temp as $$
 select case
   when not small_bare then 'ready'
   when b.status='recorded' and exists(
     select 1 from public.transactions t
     where t.owner_id=owner and t.transaction_id=b.transaction_id
       and t.status='active' and t.type='expense' and t.category='Fees'
       and t.amount=b.amount and t.amount>0 and t.currency=b.currency
       and t.source_update_id='bank:'||b.id::text
   ) then 'suppressed'
   else 'ready' end,
   case
     when small_bare and b.status='recorded' and exists(
       select 1 from public.transactions t
       where t.owner_id=owner and t.transaction_id=b.transaction_id
         and t.status='active' and t.type='expense' and t.category='Fees'
         and t.amount=b.amount and t.amount>0 and t.currency=b.currency
         and t.source_update_id='bank:'||b.id::text
     ) then null::timestamptz
     else checked_at end
 from public.bank_messages b
 cross join lateral(select b.direction='out' and b.kind in ('payment','hold_settle')
   and b.counterparty='' and b.amount>0 and b.amount<=10 as small_bare) scope
 where b.owner_id=owner and b.id=bank_id
$$;
revoke all on function public.alfred_bank_notice_readiness(uuid,uuid,timestamptz) from public,anon,authenticated;
