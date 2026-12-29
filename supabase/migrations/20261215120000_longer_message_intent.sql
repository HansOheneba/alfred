-- Payment resolution replies keep their pending proposal and evidence
-- fingerprint in the intent (bank:resolution:<proposal>:<sha256>), which runs
-- to about 270 characters. The old 40-character cap rejected every such reply,
-- so "It's a refund" on a payment text failed with a ledger error.
alter table public.messages drop constraint if exists messages_intent_check;
alter table public.messages
  add constraint messages_intent_check check (intent is null or char_length(intent) <= 512);
