-- Additive. Budgets start as spending trackers: onboarding saves the categories
-- people pick here, with no amount, instead of guessing budgets from income. A
-- limit only ever comes from them, from the offer on the card or in chat, or
-- from New budget. Existing budgets are left alone.
create table if not exists public.tracked_categories (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  category text not null check (length(category) between 1 and 40),
  -- When Alfred offered a limit for it in chat, which happens once.
  offer_shown_at timestamptz,
  -- When they said not now; the offer stays away for 30 days after.
  offer_dismissed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (owner_id, category)
);

alter table public.tracked_categories enable row level security;
revoke all on table public.tracked_categories from public, anon, authenticated;

-- "Delete my data" removes tracked categories along with budgets.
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
    'loans', 'bank_payment_resolutions', 'bank_notice_receipts', 'bank_messages',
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
