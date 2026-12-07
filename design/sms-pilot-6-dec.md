# What changed on 6 Dec, and what's next

All of this is on staging only. Nothing has gone to main or the live app.

---

## Part 1: What we fixed today

### 1. Notifications now work on staging

**The problem.** Staging couldn't send push notifications at all. Alfred has a background job that sends notifications, and it only runs if something calls it regularly. On staging nothing was calling it.

**What I did.** The staging database now calls that job every minute. Every minute is on purpose: about every second call fails on a connection hiccup, so calling every minute means a failed call is fixed a minute later.

**Then the amount.** Your first notification said "There's a private update for you, open Alfred to review", with no amount. That's a privacy setting meant for people who don't want amounts on their lock screen. It was on by default. Notifications now always show the amount, like "GH₵5.00 to MTN".

### 2. Transfers between your accounts show in Activity

**The problem.** When you moved money from MoMo to Absa, Alfred knew it was a transfer and kept it out of your spending. But it then hid it completely, so Activity never showed it.

**What it looks like now.** One row per transfer:

- **MoMo to Absa**, with "Between accounts transfer" underneath
- The amount in grey with no + or −, because it isn't money in or out
- The fee, if there was one, as its own row, because the fee really is spending

Your totals didn't change. Only the fee counts.

### 3. ECG PowerApp withdrawals count as your own money moving

**What was wrong.** On 5 Dec you withdrew money from your ECG PowerApp balance to MoMo. MoMo's texts said "Payment received … Reference: PowerApp Balance withdrawal". Some got matched with ECG's own text and became transfers. Two GHS 1.00 ones didn't, so Alfred counted them as income. That's your own money, not income.

**The rule now.** Any MoMo credit that says "PowerApp Balance withdrawal" is your own money coming back. It's a transfer, even if ECG never sends its own text. Without ECG's text, Activity shows it as **PowerApp to MoMo**.

**The two old ones.** I fixed them on staging. They're transfers now, and your Money in for 5 Dec dropped by GHS 2.

### 4. Payment texts without the word "balance"

**What happened.** You bought GHS 10 airtime from Absa. MTN texted:

> MTN payment accepted. Cust Ref … Amt GHS 10.0 Trans ID …

Alfred never saw it, for two reasons:

1. **Your automation only wakes on texts containing "balance".** This text doesn't have it.
2. **Alfred had no rule for this kind of text.** Even if it had arrived, Alfred couldn't have read it.

**Fix 1: the trigger word is now "GHS".** Every one of your real payment texts so far has "GHS" in it, including this one. You've already changed it on your phone.

**Fix 2: a general rule for payment confirmations.** It works for any company, not just MTN:

- **"<company> payment accepted / made / completed / successful"** plus an amount = money out to that company
- **"payment received"** = money in
- The amount has to sit right next to that phrase. A balance figure on its own never counts.
- The Trans ID stops the same text being counted twice.
- Your phone number in "Cust Ref" is cut down to the last 4 digits before it leaves your phone.

**Fix 3: when Absa texts about the same payment.** One purchase can send two texts: MTN's, and Absa's "GHS 5.00 has been debited … as of 06 Dec 2026 23:34". That's one payment.

- Absa's text says what time the money actually left, not just when the text arrived.
- If the amount matches and Absa's stated time is within 5 minutes of MTN's text, Alfred treats them as the same payment.
- It counts once and fills in "paid from Absa".
- This still works if Absa's text turns up a day late, because Alfred goes by the time written inside it.
- If two purchases could match, say you bought GHS 10 of airtime twice in a few minutes, Alfred asks you in Chat instead of guessing.

### 5. Your GHS 5 test logged once, but Chat showed two cards

**What happened.** The matching worked. Your money was counted once: one entry, paid from Absa. But each of the two texts posted its own card in Chat, so it looked like it logged twice.

**Fix.** When a second text joins a payment that's already logged, it no longer posts a card. One payment, one card. I also deleted the extra card from tonight.

---

## Part 2: What's still not right

1. **"Manual / cash" on payments with no account yet.** When MTN's text arrives before Absa's, Alfred doesn't know which account paid yet. Activity labels that "Manual / cash", which is wrong. You didn't pay cash, Alfred just doesn't know yet.

2. **The setup videos still show "Balance".** The four "Turn on the automation" videos show "Balance" being typed. New people would follow the video and set the old word. I can't record them.

3. **Capital letters, untested.** ECG writes "GHs", not "GHS". I believe iPhone's "Message Contains" ignores capital letters, but nobody has checked. If it doesn't, PowerApp texts would stop arriving.

4. **One kind of card text has no "GHS".** One prepaid card format writes "GHANA CEDIS" in words. Those texts won't wake the automation now. None of your texts look like that, but someone else's card might.

5. **Not seen on your phone yet:**
   - a notification with the amount, from a new payment
   - a new purchase showing only one card in Chat

6. **Leftover from before.** A "Money out" budget offer is still sitting in Chat.

---

## Part 3: The plan, in this order

| # | What | Who | Why this order |
|---|---|---|---|
| 1 | Buy GHS 1–2 airtime from Absa again | You | Checks three things at once: one card in Chat, a notification with the amount, and "paid from Absa" |
| 2 | Send yourself a PowerApp-style test, or wait for the next real ECG text | You | Shows whether "GHS" catches "GHs" (capital letters) |
| 3 | Replace "Manual / cash" with "Account not known yet", which changes to the real account once the bank's text arrives | Me | Wrong label on screen, small fix |
| 4 | Remove the old "Money out" budget offer from Chat | Me | Quick cleanup |
| 5 | Re-record the four setup videos with "GHS" | You | Without it, new people set up the old word. Needed before anyone new joins |
| 6 | Decide about the "GHANA CEDIS" card texts | Us | Only matters if a tester has that card. Leave it until someone does |

If step 2 shows capital letters do matter, we'd need to pick a different word before step 5. That's why the videos come after the tests.
