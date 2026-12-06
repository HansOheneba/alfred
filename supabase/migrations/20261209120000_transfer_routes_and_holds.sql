-- Additive. Transfers between someone's own accounts:
-- * held_until: a text that may be one side of a transfer waits, unseen, for its
--   other side. No notice, push or Telegram message goes out while it's held.
-- * transfer_routes: routes Alfred has learned (Hubtel → MoMo), from a "Yes, I
--   moved it" or a pair the texts proved, so the same route never asks again.
alter table public.bank_messages add column if not exists held_until timestamptz;
create index if not exists bank_messages_held_idx on public.bank_messages (owner_id, held_until) where held_until is not null;

create table if not exists public.transfer_routes (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  from_source text not null check (char_length(from_source) between 1 and 32),
  to_source text not null check (char_length(to_source) between 1 and 32),
  known boolean not null default true,
  declines smallint not null default 0 check (declines >= 0),
  updated_at timestamptz not null default now(),
  primary key (owner_id, from_source, to_source)
);
alter table public.transfer_routes enable row level security;
revoke all on table public.transfer_routes from public, anon, authenticated;

-- A held text isn't ready for a notice until it's settled.
create or replace function public.alfred_bank_notice_readiness(
 owner uuid,bank_id uuid,checked_at timestamptz
) returns table(state text,ready_at timestamptz)
language sql stable strict security invoker set search_path=public,pg_temp as $$
 select case
   when b.held_until is not null then 'waiting'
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
     when b.held_until is not null then b.held_until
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

-- "Delete my data" also forgets learned transfer routes.
create or replace function public.alfred_delete_owner_data(owner uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  removed jsonb := '{}'::jsonb;
  counted bigint;
  name text;
begin
  if owner is null or not exists (select 1 from public.profiles where id = owner) then
    return jsonb_build_object('status', 'missing');
  end if;
  -- Children first where a foreign key would otherwise block the delete.
  foreach name in array array[
    'finance_import_native_origins', 'imported_finance_sources', 'finance_import_receipts', 'finance_import_previews',
    'investment_contributions', 'investment_holdings', 'investment_values', 'investments',
    'loans', 'bank_payment_resolutions', 'bank_notice_receipts', 'bank_messages', 'sms_test_receipts',
    'transactions', 'budgets', 'tracked_categories', 'bills', 'savings_goals', 'people', 'custom_categories', 'payee_rules',
    'account_rule_events', 'account_rule_states', 'accounting_events', 'accounting_undo', 'accounting_states',
    'label_undo', 'corrections', 'pending_actions', 'pinned_charts',
    'chat_message_notification_deliveries', 'chat_message_read_state', 'chat_message_presence', 'messages',
    'assistant_notes', 'about_me', 'turn_traces', 'processed_updates',
    'budget_alert_sends', 'checkin_sends', 'checkin_nothing_logged', 'milestone_days', 'transfer_routes', 'reminder_deliveries', 'notification_deliveries'
  ] loop
    if to_regclass('public.' || name) is not null then
      execute format('delete from public.%I where owner_id = $1', name) using owner;
      get diagnostics counted = row_count;
      if counted > 0 then removed := removed || jsonb_build_object(name, counted); end if;
    end if;
  end loop;
  return jsonb_build_object('status', 'deleted', 'removed', removed);
end;
$$;

revoke all on function public.alfred_delete_owner_data(uuid) from public, anon, authenticated;
