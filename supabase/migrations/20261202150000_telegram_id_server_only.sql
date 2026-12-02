-- The browser could save any Telegram ID on its own account through the
-- Supabase API, with nothing proving the person owns that Telegram account.
-- Whoever saved someone else's ID would then receive that person's messages.
-- Only the server links a Telegram ID now (from an invite), so the browser
-- roles keep read access to their own row and lose the update.

revoke update (telegram_user_id, updated_at) on table public.telegram_accounts from authenticated;
revoke update on table public.telegram_accounts from authenticated;
drop policy if exists telegram_accounts_update on public.telegram_accounts;
