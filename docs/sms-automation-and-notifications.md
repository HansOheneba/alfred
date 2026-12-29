# SMS automation and Alfred's notifications

This integration adds SMS automation and notification controls. Checking out,
building or testing it does not apply a database migration, create production
keys, register a device, configure a scheduler or send a real notification.
Live use requires the separate setup and verification below.

Bank and mobile-money texts arrive from the iPhone Shortcut. The Mac collector
(Alfred Sync) and the older Mac relay have been removed. Migration
`supabase/migrations/20261204100000_drop_mac_collector.sql` drops the
`collector_event_receipts` and `collector_health` tables and their functions.
Old `bank_messages` rows with `channel = 'mac'` are kept as they are.

## Logged first, category after

A payment text from the iPhone automation is logged the moment it arrives, with
its amount, direction, date, payee and account. It counts in money out or money
in at once and shows in Activity. Chat then says "Logged ... What was it for?".

- Until it's answered, the entry's category is `Money out` or `Money in`
  (`AUTOMATIC_CATEGORY` in `lib/finance/categories.ts`). Both names are kept for
  this: nobody can make a category or a budget with them. Rows in the overview
  and transactions responses also carry `uncategorized: true`. The field is
  absent on every other row, including ones in the category `Other`.
- The text (`bank_messages`) keeps the status `needs_label` and points at the
  entry. Every answer changes that one entry in place. Between my accounts, money
  lent and money handled for someone else take it out of the totals. Changing the
  answer, or undo, brings the same entry back.
- Changing the category, removing the entry or putting it back anywhere else
  moves the text with it, through the `text_follows_payment` trigger. Apply that
  migration before deploying this code.
- If the person also types the same payment in by hand, the text joins that entry
  at the next dispatcher minute or when Chat opens, so it counts once.
- At the person's midnight Alfred stops asking about the day's texts. A payee
  rule saved since then still files the entry; otherwise it stays as it is.
- Not logged on arrival: card holds, because the money may never leave; a debit
  that looks like an earlier hold going through, because it would count twice;
  and payments read from a photo.
- Texts that were waiting before this change have no entry until answered. They
  are not backfilled.

Card actions: `POST /api/bank/reason/always` `{ bankMessageId, on }` saves or
deletes the payee's rule for the payment's current category, and
`POST /api/bank/reason/restore` `{ bankMessageId }` puts a removed payment back.
Chat history shows them as `always: { payee, on }` and `canPutBack: true`.
`GET /api/bank/reason` also returns `bankMessageId`, `always` and
`source: { label, text }`, the stored text with long numbers masked.

## What is implemented

- Streaming SMS request-size enforcement independent of `Content-Length`, strict
  UTF-8 decoding and bounded JSON traversal. Rejection logs exclude arbitrary
  headers, message contents, field names and credentials.
- Separate account choices for Money in chat, Money out chat, payment push,
  bill reminders and weekly overviews. All five default off. Chat choices save
  after a server acknowledgment. The explicit device-enable action requests
  browser permission, links this device and enables payment notifications only.
  Reminders and saved devices are collapsed by default.
  Lost responses are shown as unconfirmed, with a read-only reload action.
- Deterministic Alfred messages in the authenticated conversation. A recognized
  incoming or outgoing alert is described as an alert, not independently verified settlement.
  Recognizing a provider alone never establishes purpose. Alfred acknowledges a
  meaningful saved classification on the owner's active principal record, and
  asks “What was it for?” when the alert still needs a category. Existing saved
  `Other`/`Misc` rules continue filing across all channels, even with automation
  off. A generic classification is not claimed to explain the purpose.
  An existing settled record with an unclear purpose directs correction through
  Review; a purpose reply cannot create a second income entry for it.
  Model-read or unknown alerts say “possible” and request review. Recognized
  transfers, loans, investments and card holds use neutral class-specific wording.
  Negative expenses reduce recorded spending without being guessed to be income
  or necessarily a refund. Skipped alerts generate no announcement. Existing
  incoming consent is preserved; outgoing announcements require their own opt-in
  and activation timestamp.
- An atomic message-plus-receipt write scoped to the owner and bank message.
  Duplicate ingestion and recovery cannot repeat that message, and clearing the
  conversation does not replay it. A classification change is rechecked before
  writing. Receipt state is operational data, not history to import or replay.
- Generated notices are excluded from later model-history input and require no
  additional model call. The existing user-requested finance context and optional
  unfamiliar-bank parsing remain separate features.
- Purpose replies are bound to the specific alert displayed in chat, including
  across retries and a newer arriving alert. A clear answer uses the existing
  labeling flow for that one alert; it does not learn a sender rule or label
  other waiting payments. Clear declarative hedges are accepted only when the
  category/details match the person's words; unresolved alternatives get a
  specific clarification. Thanks/ok get a natural no-change acknowledgment.
  Clear conventional gift-purpose language such as “birthday money from grandma”
  is sufficient evidence for Gift; a family relationship alone is not. Clear
  tenant rent and explicit repayment wording retain their financial meanings.
  A description such as “school fees from dad” still needs its financial type
  when the words do not establish gift, repayment, loan or own money.
  Stale or known alerts
  cannot fall through to another payment or an unrelated confirmation.
  The composer shows the payment reply context and offers “Start a new topic”
  for a separate request; that first turn carries no older payment or pending
  confirmation target. The explicit choice survives retries.
  After a closed notice, an explicit independent expense or budget request can
  start its own confirmation. Ordinary conversation can continue without
  leaving Alfred stuck on that payment. A later bare “yes” cannot revive an
  older pending action, and a purpose reply cannot duplicate incoming money.
  After a closed outgoing notice, one clearly separate expense or explicitly
  grounded income request can start its own confirmation. Captured principal,
  fee and fee-inclusive amounts remain protected; an unresolved external match
  or ambiguous amount/currency/date needs “Start a new topic”. The source's
  actual open-purpose state overrides stale client metadata. Multiple model
  actions cannot ride along with one grounded request. Conservative income
  wording such as “I got paid…” may still need that explicit topic boundary.
- Web Push subscriptions and delivery records remain server-only. Notification
  payloads contain fixed discreet copy and fixed authenticated destinations,
  without amounts, names, balances or raw SMS. An encrypted payment payload may
  include an opaque bank-message UUID locator for the fixed Accounts destination.
  The authenticated page resolves only its owner's exact source; a locator is
  never authorization. Separate payments have separate stable notification tags.
  The existing
  service worker imports the push handlers; there are no competing root workers
  and no financial response cache is added.
- An explicit test sends to one owned active browser, with a durable 30-second
  cooldown using the database's canonical device UUID. It never changes a
  financial record or account preference, and reports provider acceptance or
  uncertainty rather than claiming the notification was displayed.
- Newly ingested production batches commit bank evidence and financial effects
  in one owner-serialized database transaction. External parsing finishes first.
  A failed batch rolls back; a possibly committed transaction is never replayed
  internally. Historical partial records are not guessed at or rewritten.
- Owner/origin checks and displayed-account binding protect preference/device
  writes. Device endpoints cannot be reassigned between accounts. Devices are
  capped, and subscription expiry is respected.
- Idempotent per-event/device queues, rechecked preferences and activation epochs,
  bounded concurrency and deadlines, and independent recovery after bank commit.
  An ambiguous connection result or process interruption is not blindly resent.
  Provider acceptance is not proof that a notification appeared on the device.

## Announcements and scheduled notices

Alfred announces both financial directions in private chat and keeps the
existing Review flow. Received provider texts include alerts about outgoing
money, so sent personal messages are never needed. Alerts more than 24 hours old
may update records or appear in Review without a new chat announcement;
announcement opt-in times also apply. Some alerts still need review rather than
automatic recording. Neither a notice click nor a push changes a financial
classification.

Bill reminders use the owner's timezone at 09:00 the day before an active,
confirmed bill. Imported inactive bills stay inactive. Weekly notices use Sunday
18:00 in the owner's timezone and are conservatively suppressed without an
accepted automatic provider alert in the last 48 hours. This freshness heuristic
is not a health or heartbeat check; a quiet but current account may
not receive a weekly notification. If the account already has a linked Telegram
chat and the backend bot is configured, existing payment summaries/questions
can send payment details there independently of the new chat and push choices.
This work does not link Telegram or verify production destination settings.

## Fictional previews and checks

The demo page `/preview/sms-automation` renders fictional known-purpose,
unknown-purpose and uncertain alerts using the actual message builder. Its
fictional reply interaction shows a clear answer and a vague clarification.
Its controls cannot request
permission, register a browser, write settings or send notifications.

```sh
ALFRED_LOCAL_PREVIEW=1 npm run dev -- --hostname 127.0.0.1 --port 3117
```

The three demo pages are available with the local flag in development/test and
in Vercel preview deployments. They stay unavailable in the main production
environment. Only GET/HEAD requests to these exact demo paths bypass the auth
proxy; they do not read an account, refresh a session or contact configured
services. Real app routes retain their normal authentication and data behavior.
The placement preview
is `/preview/automations#automations`, using the shared Settings navigation and
real Automations components with fictional, inactive preferences. Other section
buttons show read-only placeholders in this fictional preview. All five demo
notification choices can be toggled and saved for the current visit, with a
reset control. Reload starts with all five off; no real preferences are saved.
The sample device-enable and test interactions are labelled simulations and do
not request permission, register a device, write preferences or send a push.

Actual SMS capture and notification choices are under **Settings → Automations**,
after Reminders. Existing **Bank messages** tools stay in place, including keys,
manual forwarding and review. Old `#notifications` links open Automations.

Old or unverifiable browser push keys require an explicit reconnect, preserving
the existing subscription. With payment choices off, bank automation performs
one preference read and no notice/push/queue work. The SMS route retains its
60-second maximum. Chat and push start independently after persistence, with
up to 25 seconds of delivery time capped at 55 seconds from request start.
Slow chat work cannot consume the push transport's completion budget. A later
scheduled check recovers unfinished queue work without another SMS.

Operator configuration and read-only readiness checks are documented separately
in [automations-operations.md](automations-operations.md). Consumer Settings
shows concise availability rather than keys, scheduler instructions or schema
diagnostics. The readiness checker does not provision or verify live services.

Payment nudges have no overnight hold: opted-in eligible alerts can dispatch
immediately, including overnight. Transport retries and recovery remain durable;
this is not a promise of instant display by a browser or operating system.
Every positive eligible amount, including 0.50, is announced without an
amount-based settling delay. Bare debits remain visible for review and do not
wait for another alert. Confirmed fee-only evidence suppresses a separate
principal notice. A fee SMS arriving first can initially produce a purpose
question; later fee linking can leave that question outdated. The source is
rechecked before another label is applied. That accepted trade-off avoids delaying
legitimate payments. No small-payment skip is reinstated and existing financial
records are not rewritten.
Bill and weekly schedules, account/device activation cutoffs and opt-outs remain
unchanged. New push opt-ins fail closed without configured recovery and a recent
completed authenticated dispatcher check-in. Scheduler registration and
production health are not established by this implementation.
The draft policy cleanup releases only never-attempted legacy payment holds.
Already-attempted legacy rows need metadata review because the earlier schema
did not distinguish an overnight hold from retry backoff; retries must not be
shortened blindly.

```sh
npx --no-install next typegen
npm run typecheck
npm test
npm run build
# Supported alternative when the environment prevents Turbopack's local worker port:
NEXT_TELEMETRY_DISABLED=1 npm run build -- --webpack
```

## Activation remains a separate operation

Before live use, review and approve each applicable step:

1. Review the target database's applied history, then apply only reviewed pending migrations
   through the normal database workflow: notifications, bank-notice receipts,
   notification recovery, immediate-payment policy cleanup, both-direction
   activity announcements, fee-notice readiness and the Mac collector removal.
   The general runner applies all pending migration files, not a hard-coded
   pair. None has been applied to a real database here.
2. Create and store the intended account forwarding key through the approved
   private input flow.
3. Supply Alfred's own VAPID public/private keys and subject using the normal
   secret-management flow. No reference credentials or contact values are copied.
   Push requires `ALFRED_PUSH_DELIVERY_ENABLED=true` plus explicit per-account and
   per-browser opt-in. Merely configuring keys cannot enable a preference.
4. Before enabling any device push, including payment nudges, configure an
   authenticated caller for `POST /api/notifications/dispatch`, with `ALFRED_NOTIFICATION_CRON_SECRET`
   and `ALFRED_NOTIFICATION_SCHEDULES_ENABLED=true`. Record the actual schedule
   identifier in `ALFRED_NOTIFICATION_RECOVERY_SCHEDULE_ID` and its interval in
   `ALFRED_NOTIFICATION_RECOVERY_INTERVAL_SECONDS` (60–300 seconds). A completed
   authenticated dispatcher check-in must be recent before push can be enabled;
   metadata alone does not prove that a schedule exists. Delivery has its own
   master gate. See `lib/notifications/README.md` for the recovery contract.
   No cron or automation has been registered by this work.
5. Verify actual acceptance only from naturally arriving authorized alerts. Do
   not fabricate SMS, run test ingestion or send a test push without authorization.

Forwarding sends selected text/sender/time to the fixed Alfred ingestion URL.
Alfred stores recognized alerts and may update fees, income/expenses and other
financial records under its existing rules. Unfamiliar eligible alerts may use
configured Claude (Anthropic) parsing.

## Rolling back "logged on arrival"

Since migration `20261229100000`, a payment text is recorded as soon as it
arrives, while its message stays `needs_label`. Older code would add a second
entry when someone answers one of those. Before putting older code back, close
them first:

```sql
update public.bank_messages set status = 'recorded'
  where status = 'needs_label' and transaction_id is not null and kind = 'payment';
```
