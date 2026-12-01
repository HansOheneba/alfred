-- Additive. Onboarding no longer asks which categories to keep a budget on, so Alfred suggests a
-- budget from real spending instead: once a category has enough payments, chat offers a monthly
-- budget for it. The offer's state (when it was shown, when they said not now) lives where the
-- other offers' state already does. A row Alfred made for a suggestion is marked here, so it is
-- never shown on Budgets or Home as a category the person chose to keep track of.
alter table public.tracked_categories add column if not exists suggested_at timestamptz;
