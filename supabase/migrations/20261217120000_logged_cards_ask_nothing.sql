-- Logged text cards no longer ask where the money came from; tapping the card changes it.
update public.messages
set body = regexp_replace(body, '\s*Where did the [^?]* (come from|go)\?$', '')
where meta ? 'paymentNotice' and body ~ 'Where did the [^?]* (come from|go)\?$';
