# Alfred redesign: build plan

The redesign is the whole product, not a reskin: screens, the logic behind them, and how Alfred talks. Figma (file `4U6W90wCu4hI1W9L60ipW7`) and the onboarding prototype (`design/onboarding-prototype`) are the source of truth. Each step below ships as its own PR, so `main` keeps working the whole way.

## Where the app is today vs the design

| Design | App today | What changes |
|---|---|---|
| Tabs: Home, Activity, Budgets, Invest, Alfred (+ Settings on web) | Now: Home, Activity, Budgets, Alfred, Settings; investments sit under Activity | Built |
| Onboarding: 4 chat questions, income slider, check-in times, reminder strength | Sign-up, then a "getting started" card on the dashboard | New onboarding flow and the profile fields it saves |
| Activity tab, with edit payment | Activity lives inside Accounts | Its own tab; editing a logged payment |
| Budgets tab; Alfred makes categories; true red when over | Budgets only exist in chat and Settings | New screen; no "needs a category", no moving money between budgets, no over-budget nudges |
| Invest only if chosen in onboarding | A Payments \| Investments switch at the top of Activity, only for people who invest | Built |
| Add: "Tell Alfred" or "Fill it in myself" | Built | Categories can have their own icon and colour |
| Reminders that don't let go (Alarmy-style) | Morning/commute/evening pings, once each, Telegram only | Repeat until logged, three strengths, lock-screen reply |
| Settings: profile, email and password screens, Reminders, Open to | Built | Only what the design has, plus Telegram |

## Order of work

1. **Foundations** (done on this branch): purple theme, true red, warm dark mode, white pages, Figma's filled tab icons, purple current tab, glass tab bar on phones, Accounts and Projects tabs removed.
2. **Onboarding** (built): the prototype's flow at /onboarding. It stores income (bracket or exact amount), where money is kept, investing, starting budgets, check-in times and reminder strength. New accounts land there first; existing accounts count as done. The Invest tab hides for people who said they don't invest, and Alfred's cached instructions now include the answers. Left out of v1: the balances question (there's no account model for it yet) and custom check-in times beyond the three.
3. **Home**: replaces Overview.
4. **Activity** (built): its own tab at /activity. Payments grouped by day, this month in and out, search with "Ask Alfred about…", filters (spending or income, several categories, how it was paid), a payment page, and editing (spent or received, amount, name, category or a new one, date, how it was paid) and deleting. Bank and accounting rows open read-only; they are changed in Accounts. Left out of v1: the time of day (payments only store a date) and "Logged from your chat".
5. **Add a payment** (built): "Add transaction" on Home and Activity opens "Tell Alfred" (the chat) or "Fill it in myself": spent or received, amount, what it was, category, date and how it was paid. A failed save says "Couldn’t save" with "Try again", and a retry can't log it twice. "New" makes a category with its own name, icon and colour (Alfred suggests both from the name); it's saved with the payment, and editing a payment in Activity uses the same sheet. Needs the `20261129110000_category_style` migration for the icon and colour to stick; until then new categories still save, with the look picked from their name. Left out of v1: the time of day.
6. **Budgets** (built): a new tab at /budgets. A month switcher; what's left across all budgets with days left, a per-day amount and how many are over; each budget with its bar (true red and "Over budget" when over); a budget counts from the day it was made (one made on 15 Nov for November leaves out 1–14 Nov; later months count in full); a budget's page with its payments that month; editing the amount (with four quick amounts) or removing it; making a new one; an empty month offers last month's budgets in one tap. Upcoming bills are out for now (they belong with automations). No nudges and no moving money between budgets.
7. **Invest** (built): no longer its own tab (Pyro, 2026-11-29). It's the Investments side of a Payments | Investments switch at the top of Activity, on the same page: switching swaps the screen in place, with no page load. The switch only shows for people who invest (from onboarding), and /investments opens Activity on Investments. Figma shows the switch on Activity and Activity · Investments (Mobile and Web), and the tab bars no longer have Invest. What it's worth, up or down since they started, what they'd put in over the last six months, what they put in overall and this month; Alfred's note when something matures within a month; where the money is; and each investment. Adding one is "Tell Alfred" or the "Add an investment" sheet. Each investment's own page is out until it's designed. Left out of v1: value history (only what was put in is dated), and the cash-accounts summary, which moves to Settings.
8. **Alfred chat** (built): keeps the tabs, no header on phones, and the message box is a glass pill floating above the tab bar ("Tell Alfred about a payment…"). Alfred's words sit in a bordered bubble beside the avatar, yours in purple; reply chips match the design. A first chat is Alfred saying hello with three ways to start: two examples that go in the box to change before sending, and "What can you do?". The "Alfred can make mistakes" line is gone. On phones, the conversation-context sheet and the hide-amounts and dark-mode buttons lived in the header; those move to Settings in step 9. Left out of v1: times under messages, day pills, voice input, and the payment-confirm and week-by-week cards drawn in the design.
9. **Settings** (built): the redesign's list, with the profile card on top. Your profile (name, then email and password on their own screens: a new email is confirmed with a 6-digit code sent to it; the password row says "Add a password" until one is saved). Currency; Reminders (how hard Alfred pushes, and each check-in's time and on/off); Budget alerts (on by default: one notification when a budget is 80% used and one when it goes over, each once per budget, between 8 AM and 10 PM, by push and Telegram; needs the `20261129120000_budget_alerts` migration); Open to (Home or Alfred); Appearance (Match my phone, Light or Dark); Download my data; Log out. Telegram has its own row and page at /settings/telegram. Hide amounts and the older sections (how Alfred replies, savings goals, bank messages, automations, categorisation rules, imports) are out until further notice: Settings sticks to the design. Out for now: Language, Lock with Face ID, Bill reminders, a profile photo, Help and feedback, and a "Budgets start on" row (budgets start the day they're made instead). The "Until you log" options (repeat interval, snoozes, lock screen) are still to be decided.
10. **Reminders engine** (built): each check-in time (say 8 AM, 1 PM, 7 PM) stands alone. Gentle sends one notification at that time. Persistent sends it, then again every 15 minutes for up to two hours (never repeating after 10 PM). Won't let go does the same and also turns the app full screen at that time, checked every minute while it's open and again whenever it's opened. A check-in is answered once, after its time, they log something, write to Alfred in chat, or tap "Nothing to log"; the next check-in still comes. Telegram gets the first one and, if still unanswered, one more after an hour. No email. Runs from the notification dispatcher every 1–5 minutes, with the daily cron as a fallback. The strength can be changed later in Settings → Reminders.
11. **How Alfred talks** (built): Alfred's standing instructions now ask for everyday words (no expenditure, allocation, cash flow, portfolio, holdings), no he or she for Alfred, and never moving money between budgets or nagging about going over one. Spending that fits no category gets a short new category in everyday words, and the server makes it when the payment is saved instead of replying "I don't know that category". The money overview reads "Came in", "Spent", "Left over" and "Where it went". Two new evals cover a new kind of spending and an over-budget question. The new lines sit in the cached part of the instructions, so each message costs about the same. Left for later: rewording the rest of the server-written replies.

## "Training" Alfred

Alfred runs on Claude through Anthropic's API. Claude can't be fine-tuned on our data, so Alfred is taught through:
- **The instructions it gets every turn** (`lib/ai/persona.ts`, `lib/ai/prompts.ts`): rewritten for the redesign. Everyday words, no finance jargon, no "he", never suggesting moving money between budgets, making categories without asking, knowing what was said in onboarding (income bracket, goals, check-in times).
- **Evals** (`evals/`): example conversations with the answers we expect. They lock the new behaviour in so it doesn't drift, and run once on a PR with the `run-evals` label (about 130 model calls, paid from the owner's Anthropic account; never looped).
- **What we tell it about the person**: onboarding answers go into the cached part of the instructions, so it costs nothing extra per message.

No extra model calls per message and no move to the pricier model are planned; each PR says so if that changes.

## Decided (Pyro, 2026-11-29)

- **No Accounts tab.** The tab is now "Activity" (it opens the activity list, which still lives on the Accounts page until Activity gets its own screen). Account balances move to Home and Settings.
- **Projects tab dropped** for now. The page still exists at /projects; it's just not in the tabs.
- **Telegram stays** alongside the web app and the phone app.
- **Start the phone app now**, alongside the web redesign.

## Reminders on the web

A website can't ring like an alarm, take over the lock screen or keep a notification pinned. What it can do, and what we build:
- **Repeat until answered.** The server sends a push every 15 minutes (Persistent and Won't let go) until they log, write to Alfred or tap "Nothing to log". Each one replaces the last, so the phone shows one reminder that keeps coming back, not a pile.
- **Badge** on the home-screen icon until the check-in is answered.
- **Take over the app** (Won't let go). At the check-in's time, or when they next open Alfred, the full-screen check-in comes up until they answer.
- **Telegram too**: the first check-in, and one more after an hour if still unanswered.
- **Going live** needs the existing push setup switched on (`VAPID_*` keys, `ALFRED_PUSH_DELIVERY_ENABLED=true`) and the dispatcher schedule registered (see `docs/automations-operations.md`). Without push, check-ins still go to Telegram.
- On iPhone, push only works once Alfred is added to the Home Screen (iOS 16.4+), and the permission prompt has to come from a tap. Action buttons on web notifications are unreliable on iPhone, so the notification opens the check-in instead.

## The phone app

**Approach:** Expo (React Native) in this repo, so it shares TypeScript, `lib/` logic and the existing API with the web app. Reminder strength by platform:
- **iPhone, "Won't let go":** AlarmKit (iOS 26) lets apps schedule real alarms that ring through silent mode and Focus, full screen, after the person allows it. That is what makes Alarmy-style persistence possible.
- **iPhone, "Persistent":** time-sensitive notifications (break through Focus), repeated, with a reply box to type what they spent from the notification.
- **Android:** exact alarms plus a reply box. Full-screen alerts need the person to switch on "full-screen notifications" for Alfred, since Google Play only grants it automatically to alarm and calling apps.

**What we need:**
1. **Apple Developer Program**: $99/year. As an organisation (shows a company name on the App Store) it needs a free D-U-N-S number, which can take up to a month; as an individual it's quicker and shows a personal name.
2. **Google Play developer account**: $25 once. A personal account made now must run a closed test with at least 12 testers for 14 days in a row before it can publish. An organisation account (D-U-N-S again) skips that.
3. **Decide whose name the accounts are in** (Hans's, Pyro's, or a company), since it shows publicly as the seller.
4. A Mac with Xcode (have it), plus an iPhone and an Android phone for testing alarms.
5. **Store listing:** privacy policy URL, support URL, icons, screenshots.
6. **Push setup:** an Apple push key and Firebase for Android. Both are free.

Building and running on the simulator needs none of the paid accounts, so the app can start now; the accounts are only needed to put it on real phones and in the stores.
