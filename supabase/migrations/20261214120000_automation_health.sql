-- When a real text last came through the automation (logged, or turned away as not a payment), so setup can
-- say "Got it" and Settings can tell a quiet phone from one whose automation runs without the message.
alter table public.ingest_tokens add column if not exists last_text_at timestamptz;
alter table public.ingest_tokens add column if not exists last_text_kept boolean;
