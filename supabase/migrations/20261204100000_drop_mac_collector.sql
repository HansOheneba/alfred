-- The Mac collector is gone: bank texts now arrive only from the iPhone
-- Shortcut. Its receipts and health rows held hashes and counts, never SMS
-- text or money records. Old 'mac' rows in bank_messages stay as they are.
drop function if exists public.alfred_claim_collector_event(uuid, text, text);
drop function if exists public.alfred_complete_collector_event(uuid, text, text, uuid, uuid[]);
drop function if exists public.alfred_release_collector_event(uuid, text, text, uuid);
drop function if exists public.alfred_record_collector_health(uuid, uuid, text, integer, integer, integer, integer, integer, timestamptz, timestamptz);
drop function if exists public.alfred_forget_collector_health(uuid, uuid);
drop table if exists public.collector_event_receipts;
drop table if exists public.collector_health;
