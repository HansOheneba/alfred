-- iPhone pilot test mode. While it's on, forwarded texts are read exactly as
-- live but nothing is logged and no model is called: each one leaves a
-- receipt of what was read (parsed fields only, never the text) so the app
-- can show "Test received".
alter table public.ingest_tokens add column if not exists test_mode boolean not null default false;

create table if not exists public.sms_test_receipts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  receipt jsonb not null check (jsonb_typeof(receipt) = 'object')
);
create index if not exists sms_test_receipts_owner_created on public.sms_test_receipts (owner_id, created_at desc);
alter table public.sms_test_receipts enable row level security;
revoke all on public.sms_test_receipts from public, anon, authenticated;

-- "Delete my data" also clears test receipts: 20261201120000 plus sms_test_receipts.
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
    'budget_alert_sends', 'checkin_sends', 'checkin_nothing_logged', 'reminder_deliveries', 'notification_deliveries'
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
