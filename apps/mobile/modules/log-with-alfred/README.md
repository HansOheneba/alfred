# Log with Alfred

The Shortcuts action that sends payment texts to Alfred. It checks each text on
the iPhone first, with the same rules as the older Send to Alfred shortcut. A
code or a private message never leaves the phone; Alfred only hears that one was
skipped, and why.

- `ios/` holds the Swift. `app.json` lists it under `experiments.inlineModules`,
  so Expo compiles it into the Alfred app target and not into a pod. Xcode reads
  an app's actions from that target, and that is how Shortcuts finds this one.
  Everything in `ios/` goes into the app, so keep other files out of it.
- `ios/PaymentFilterPatterns.swift` is generated. After changing
  `lib/bank/sms-filter.ts`, run
  `npx vitest run tests/mobile-log-with-alfred.test.ts -u`.
- `tests/main.swift` is run by that same test on a Mac with Swift.
- A text Alfred can't read without AI waits on the phone until the person lets AI
  read their texts. Their answer is kept with the key, and `allowAi` changes it.
- When logging breaks, Alfred says so in Chat, with a button that fixes it.
  `automationStatus` in `src/lib/automation-view.ts` decides what's wrong, and
  `src/lib/logging-trouble.ts` when to bring it up.
- Anything new kept with the key or a waiting text has to be optional. Otherwise an
  update can't read what the last version kept, and people lose their waiting texts.
- It builds for iOS 16.4 and later, the same as the rest of the app.

## Try it on an iPhone

Use a staging build and a test account: these texts are logged as payments.
You need a second phone to send them.

1. Install the build, open Alfred, sign in and turn on payment texts.
2. In Shortcuts, search the actions for "Log with Alfred". It should be there.
3. Make the automation. On iOS 27, follow the clips in the app. Their words are
   `SETUP_TAPS` in `src/lib/automation-view.ts`. Allow Running When Locked is
   already on. If a screen looks different, retake its clip and its picture, in
   light and dark, in `assets/images/shortcuts`:
   - The clips (`*-clip-*.webp`, 720 px wide) are recorded in the simulator on an
     iPhone 18 Pro on iOS 27.3, with a mark drawn on each tap. Start each one on
     the screen people land on. Use `img2webp -lossy -q 80` or higher: below that,
     faint leftovers of the last screen stay behind.
   - The pictures (804 px wide) are for people with Reduce Motion on. Measure the
     ringed part again after retaking one.
   Before iOS 27: Automation, +, Message, contains GHS, Run Immediately, New
   Blank Automation, add Log with Alfred.
4. Before iOS 27, look at the action. Its Message should already say Shortcut
   Input. If it is empty, note that down and set it by hand. On iOS 27.3 it
   starts empty. Pick the message from the row above the keyboard; a typed
   "Message" counts as no text.
5. Lock the phone. From the other one, send: `Payment made for GHS 1.00 to CHOP
   BAR Current Balance: GHS 9.00. Reference: test. Transaction ID: 52100000101.`
   Alfred should log it once, without the phone being unlocked or Alfred opening.
6. Send: `GHS 5.00 pending. Your OTP is 0099.` Nothing should be logged.
7. Make a second shortcut: a Text action holding a payment text with a new
   Transaction ID, then Log with Alfred. Turn on Airplane Mode with Wi-Fi off and
   run it. The result should be "Saved. Alfred will send it later". Go back
   online and open Alfred. The payment should appear once.
8. Swipe Alfred away in the app switcher, then repeat step 5 with a new ID.
9. Restart the phone, unlock it once, lock it, then repeat step 5 with a new ID.
10. In Settings > AI and your data, tap Stop sharing. Send: `Credit Alert!
    Acct: ****5678 Amt: GHS 3.00 Desc: TEST Bal: GHS 13.00`. Nothing should be logged,
    and Settings > Automated logging should say 1 text is waiting. Go to the
    Dashboard: Alfred's tab should have a badge. In Chat he should say so too, and
    the badge should go. Tap Let AI read it there, then Agree. The payment should be
    logged once.
11. Sign out and repeat step 5 with a new ID. Nothing should be logged. Sign in
    again. In Chat, Alfred should say he's lost touch with your payment texts. Tap
    Fix it, then repeat step 5 with a new ID. It should be logged.
12. In the automation, clear the action's Message and repeat step 5 with a new ID.
    In Chat, Alfred should say the text reached him empty. Tap Fix it and follow it
    to the end. He should stop asking, also after a restart, until another text
    comes empty.

The iOS 27 one-tap link (`EXPO_PUBLIC_SHORTCUT_LINK`) needs its own check: share
the finished shortcut as an iCloud link, open it on another iPhone on iOS 27, and
see whether the Message automation comes with it. Nobody has seen that work yet.
