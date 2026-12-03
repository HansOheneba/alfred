-- Additive. The comeback ladder and the Sunday letter.
--
-- When someone goes quiet, check-ins change day by day instead of repeating.
-- How quiet they are is worked out from what they do (logs, messages, "Nothing
-- today"); the one thing that leaves no other trace is tapping "Keep checking
-- in", so it is kept here. reminder_preferences already has owner-scoped RLS.
alter table public.reminder_preferences
  add column if not exists checkins_resumed_at timestamptz;

-- The Sunday letter is claimed in the same ledger as check-ins, once per owner
-- and Sunday: 'chat' for the message, 'push' for its one notification. The
-- table stays server-only, as before.
alter table public.checkin_sends drop constraint if exists checkin_sends_slot_check;
alter table public.checkin_sends
  add constraint checkin_sends_slot_check check (slot in ('morning', 'commute', 'evening', 'weekly'));
alter table public.checkin_sends drop constraint if exists checkin_sends_channel_check;
alter table public.checkin_sends
  add constraint checkin_sends_channel_check check (channel in ('push', 'telegram', 'chat'));
