-- Additive. Stores what people tell Alfred during onboarding, and how hard Alfred
-- should push when they forget to log. Everyone who already has an account counts
-- as onboarded, so nobody is sent back through the welcome flow.
alter table public.profiles
  add column if not exists income_bracket text
    check (income_bracket in ('under_2k', '2k_5k', '5k_10k', '10k_20k', 'over_20k')),
  add column if not exists income_amount numeric(14, 2)
    check (income_amount is null or (income_amount > 0 and income_amount <= 999999999999.99)),
  add column if not exists money_places text[] not null default '{}'
    check (money_places <@ array['bank', 'mobile_wallet', 'cash']::text[]),
  add column if not exists invest_choice text
    check (invest_choice in ('yes', 'planning', 'no')),
  add column if not exists onboarded_at timestamptz;

update public.profiles set onboarded_at = created_at where onboarded_at is null;

alter table public.reminder_preferences
  add column if not exists reminder_strength text not null default 'gentle'
    check (reminder_strength in ('gentle', 'persistent', 'wont_let_go'));
