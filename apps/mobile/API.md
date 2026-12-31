# API the iPhone app may use

Call every path through `apiFetch` (`src/lib/api.ts`), which sends `Authorization: Bearer <access token>`. The server judges the request by that token alone. A bad or expired token is a 401, even if a valid cookie comes with it.

Unless a row says otherwise:

- Bodies are JSON. Errors are `{ ok: false, text? }`; show `text` when it is there.
- `401` sign in again. `403` with `text` means this email is not invited. `500`/`503` try again.
- Amounts are strings such as `"45.00"`; fields ending in `Minor`, and `spent`, `income`, `aside`, `minor`, are whole pesewas or cents.

Set a `user-agent` containing `iPhone; CPU iPhone OS <major>_<minor> like Mac OS X`. Announcements, onboarding, chat's setup offer and feedback all read it, and without `iPhone` the first three act as if the person is not on an iPhone.

## Account

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| GET `/api/settings` | none | `{ ok, ownerId, settings: { name, email, hasPassword, currency, timezone, checkins: { morning, commute, evening: { on, time: "HH:MM" } }, budgetAlerts, newsEmails, milestones } }` | 401, 403, 503 |
| PATCH `/api/settings` | Any of `preferredName`, `currency`, `morningEnabled`, `commuteEnabled`, `eveningEnabled`, `morningTime`, `commuteTime`, `eveningTime` | Same as GET | 400 bad value or time outside its slot, 401, 403, 500 |
| POST `/api/settings/reminders` | One of `{ budgetAlerts }`, `{ newsEmails }`, `{ milestones }`, each a boolean | `{ ok, <the same key> }` | 400, 401, 403, 500 |
| GET `/api/settings/ledger?section=budgets\|goals\|bank` | none | `{ ok, ownerId, budgets \| goals \| bank }` | 202 `{ updating: true }` try again shortly, 400, 401, 403, 500 |
| GET `/api/settings/telegram` | none | `{ ok, ownerId, botUsername }` | 401, 403, 500 |
| POST `/api/account/password` | `{ password, code? }`. 8 characters or more, 72 bytes or fewer. `code` is 6 digits | `{ ok, step: "saved" }` or `{ ok, step: "code" }` | 400 password or code, 401, 403, 429 wait, 500, 502, 503 |
| POST `/api/account/email` | `{ email, code? }`. `code` is 6 digits | `{ ok, step: "current" }` or `{ ok, step: "new" }` | 400 address or code, 401, 403, 409 email taken, 429 wait, 500, 502, 503 |
| GET `/api/account/export` | none | A zip file (`application/zip`), not JSON. Send the bearer header with the download | 401, 403, 500 |
| DELETE `/api/account/data` | none | `{ ok }` | 401, 403, 500 nothing was deleted |
| DELETE `/api/account` | none | `{ ok }` | 401, 403, 500 |

### Safeguards

- **Password.** Ask for it twice and compare on the phone. Send `{ password }`. If the person signed in within the last 10 minutes it saves at once. Otherwise the reply is `step: "code"`: a code went to their email, so ask for it and send `{ password, code }`. A code lasts 10 minutes and 5 tries. After `saved`, call `supabase.auth.refreshSession()` or `hasPassword` stays old. `supabase.auth.updateUser({ password })` is refused by the database.
- **Email.** Three steps. `{ email }` sends a code to the current address (`step: "current"`). `{ email, code }` checks it and sends a code to the new address (`step: "new"`). Then `supabase.auth.verifyOtp({ email, token, type: "email_change" })` makes the change. "Send a new code" starts again from the first step.
- **Delete data, close account.** The server asks for nothing beyond a verified sign-in, the same as for the web. The web's safeguard is a full confirmation screen with Cancel first, so the app must show one. Neither can be undone.
- After closing the account, sign out on the phone at once with `supabase.auth.signOut({ scope: "local" })`, clear saved data and delete the forwarding key from the Keychain.
- Deleting data keeps the account, settings and forwarding key.

## Home, milestones and check-ins

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| GET `/api/overview` | none | As before, plus `overview.milestones` (`MilestonesHome` or `null`) | 202 `{ updating: true }`, 401, 403, 503 |
| GET `/api/overview/transactions` | none | As before, plus `tx_day=YYYY-MM-DD` for one day's payments | 400, 401, 403, 409 records changed, 503 |
| GET `/api/milestones` | none | `{ ok, ownerId, milestones: MilestonesHome \| null }` | 401, 403, 500 |
| POST `/api/milestones` | `{ answer: "looks_right" }` | `{ ok }`. Today is checked in | 400, 401, 403, 409 no profile, 500 |
| GET `/api/checkins` | none | `{ ok, pending: null \| { slot, name, time, text, stats: { loggedToday, daysCheckedIn, usual } } }` | 401, 500 |
| POST `/api/checkins` | `{ answer: "nothing", chat? }` or `{ answer: "keep" \| "skip" \| "fewer" \| "resume" \| "fresh" }` | `{ ok }` | 400, 401, 403, 409, 500 |

`milestones` is `null` when the person turned Milestones off. In `/api/overview` it is also `null` when it could not be read.

```ts
type MilestonesHome = {
  progress: {
    today: string; // YYYY-MM-DD
    week: { date: string; done: boolean }[]; // Monday first, 7 days
    daysThisWeek: number;
    goalReached: boolean; // 3 days or more
    streak: number;
    best: number;
    totalDays: number;
    badges: { id: 'first_week' | 'checkins_7' | 'streak_4'; name: string; earnedOn: string | null; progress: number; target: number; isNew: boolean }[];
    chip: { text: string; tone: 'accent' | 'muted' } | null;
  };
  loggedForYou: { id: string; description: string; category: string; type: 'income' | 'expense'; amount: string; currency: string; time: string }[]; // today, newest first, at most 5
};
```

The web's Today sheet offers "Looks right" (`POST /api/milestones`) when `loggedForYou` has payments, and "Nothing to log" (`POST /api/checkins` with `nothing`) when it is empty.

## Onboarding, news and feedback

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| GET `/api/onboarding` | none | `{ ok, onboarded, currency, nearbyCurrencies: string[], suggestedName }`. `suggestedName` is the Google first name or `""` | 401, 500 |
| POST `/api/onboarding` | `{ preferredName, checkIns: { morning, afternoon, evening: { enabled, time: "HH:MM" } }, currency?, budgets? }`. All three check-ins are required. `budgets` holds any of `groceries`, `transport`, `eating`, `rent`, `utilities`, `data`. Other keys are refused | `{ ok, tracked: string[] }` | 400, 401, 403 not invited, 500 |
| POST `/api/onboarding/texts/chat-step` | `{ step: "copy" \| "add" \| "link" \| "automation" \| "done" }` | `{ ok }`. Moves chat's setup guide | 400, 401, 403, 409 step has moved on, 410 texts off, 500 |
| GET `/api/whats-new` | none | `{ ok, posts: { id, postedAt, updates: { icon, heading, line }[] }[] }`, newest first | 401, 403, 500 |
| POST `/api/announcements` | none | `{ ok, show: "balance-texts" \| null }`. Shown once per person, and it also adds the chat message | 401, 403, 500 |
| POST `/api/announcements/answer` | `{ id: "balance-texts", answer: "set_up" }` | `{ ok }` | 400, 401, 403, 500 |
| POST `/api/feedback` | `FormData`: `body` (4,000 characters or fewer), `kind?` (`broke`, `confusing`, `idea`), up to 3 `screenshot` files. JPEG only, 1.4 MB each, 4.4 MB together | `{ ok, id }` | 400, 401, 403, 413 too big, 429 more than 10 an hour, 500, 503 |

`icon` is one of the names in `lib/whats-new.ts`. Check-in times must fit their slot: morning before 12:00, afternoon 12:00 to 16:59, evening from 17:00.

## Categories

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| GET `/api/categories` | none | `{ ok, ownerId, categories: { categoryId, name, type, icon?, tone?, createdAt }[] }`. Only the person's own | 401, 403, 500 |
| POST `/api/categories` | `{ name, type: "expense" \| "income" }` | `{ ok, category }` | 400, 401, 403, 500 |
| DELETE `/api/categories` | `{ categoryId, moveTo? }` | `{ ok, name, movedTo, moved }` | 400 pick where payments go, 401, 403, 404, 500 |

## Automated logging

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| GET `/api/bank/automation` | none | `{ ok, ownerId, logging, lastPayment, banner }` | 401, 403, 410 texts off, 500 |
| DELETE `/api/bank/automation/banner` | none | `{ ok }`. Hides Home's banner for good | 401, 403, 500 |
| GET `/api/bank/token` | none | `{ ok, linked, rejected, signals, health }`. `health` is `not_set_up`, `old_key`, `not_linked`, `no_text`, `waiting` or `working`. For watching setup live, and for when a payment text failed, which Chat shows | 401, 403, 410, 500 |
| POST `/api/bank/token` | `{}` or `{ replace: true }` | `{ ok, token, account, paste, link }` | 401, 403, 409 `{ linked: true }`, 410, 500 |
| POST `/api/bank/automation/unlink` | none | `{ ok, logging }`. Every key stops working | 401, 403, 404 not set up, 410, 500 |
| DELETE `/api/bank/token` | none | `{ ok }`. Off. Every key stops working | 401, 403, 410, 500 |

```ts
type Logging =
  | { status: 'not_set_up' } // off
  | { status: 'on' | 'not_linked'; lastText: string | null; problem?: 'old_key' | 'no_text' | null };
type LastPayment = { id: string; description: string; category: string; paymentMethod: string | null; type: 'income' | 'expense'; amount: string; currency: string; loggedAt: string } | null;
```

`lastText` is when a payment text last arrived. `lastPayment` is the newest payment Alfred logged from a text; its `paymentMethod` is `null` when the account is not known. `banner` says whether Home should offer setup.

### The forwarding key

1. If the Keychain has a key, use it. The server keeps only a hash, so it can never show a key again.
2. Otherwise `POST /api/bank/token` with `{}`. Save `token` and `account` in the Keychain at once.
3. A `409` with `linked: true` means a key is already in use, usually by the person's Shortcut. Ask them, then send `{ replace: true }`. Never send `replace` on your own or in a retry.
4. Link it: `POST /api/ingest/sms` with an empty body and `x-alfred-link: 1`. Until that call, or the next text from any working key, the status reads `not_linked`.

An account has one current key. Making a new one retires the old key, but a retired key keeps working, so an existing Shortcut goes on sending. Alfred remembers the last 5 retired keys, so a Shortcut's key stops on the sixth replacement after it. Unlinking, or turning logging off, stops every key at once, the app's included: delete it from the Keychain too.

| Method and path | Headers | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| POST `/api/ingest/sms` | `Authorization: Bearer <forwarding key>`, not the sign-in token. `x-alfred-account: <account>`. `x-alfred-ai: no` until the person lets AI read their texts | `{ text, receivedAt?, test? }`. `text` is 4,000 characters or fewer, `receivedAt` an ISO time. Other keys are refused | `{ ok, outcome: "logged", found, duplicates, needsLabel }` or `{ ok, outcome: "test", receipt }` | 400 `empty` or `bad_request`, 401 `missing_key` or `invalid_key`, 413 `too_large`, 422 `dropped` (not a payment text) or `needs_ai`, 429 `rate_limited`, 500 `failed`, 410 texts off. The code is in `error` |
| POST `/api/ingest/sms` | As above, plus `x-alfred-link: 1` | empty | `{ ok, outcome: "linked" }`. Also turns on chat's mentions of logged payments | As above |

`needs_ai` only answers a text sent with `x-alfred-ai: no` that Alfred can't read without AI. Nothing was kept or shared, so hold it on the phone and send it again, without the header, once they agree. Every other text is logged as usual. Sent with no header, or any other value, AI may read it.

Do not call this one through `apiFetch`, which would replace the key with the sign-in token. A key the server does not know, sent with `x-alfred-account`, is what makes the status show `old_key`.
