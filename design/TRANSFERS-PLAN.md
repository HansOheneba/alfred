# Transfers between your own accounts: the plan

## Goal

When someone moves money between their own accounts (Hubtel to MoMo, Absa to MoMo, MoMo to Absa), Alfred shows one notice, counts it as one transfer, and counts only the fee as spending. It never asks "What was this for?" about a transfer. It asks at most once per route, and after that it knows.

## What the person sees

- **Nothing half-done ever shows.** Today the first text is logged and shown straight away, then undone when the second arrives. Anyone who opens Chat in between sees a payment that later turns into something else. Instead, a text that could be one side of a transfer is held quietly: no notice, no entry, no push. It appears once, already settled:
  - the other side arrives: one notice, "Hubtel → MoMo", with the fee if there was one;
  - the hold runs out: one notice with the question (or logged as a transfer if the route is known).
- Ordinary payments (a shop, a person, a card) are not held. They show at once, as today.
- If Alfred isn't sure, the notice asks: **"Did you move GH₵1.00 from Hubtel to your MoMo?"** with **Yes, I moved it** / **No**.
- After a yes (or a pair that proves itself), the same route never asks again.

## How Alfred knows (clues, strongest first)

1. **A route it has learned.** The person said yes before, or a pair proved itself. Known route, matching amount (after fee), close in time: join it silently.
2. **Proof inside the texts.** The other side names one of the person's own accounts or their own name, or the IDs/references match. Join and save the route.
3. **A payment-rail name instead of a person or shop.** "Credit.Inv" is not a business. MTN uses it when money arrives through a rail (a bank, Hubtel, another app), not from a person's MoMo or a shop. So it says *where the money came through*, not *who sent it*. It can be the person's own Hubtel or Absa, or someone else paying them through Hubtel. That makes it a strong clue, not proof:
   - With a matching side from one of their accounts (same amount after fee, within minutes): join it.
   - Without one yet: hold it up to 3 minutes for the other side (step 3 below).
   - Still alone after the hold: ask "Did you move GH₵X to your MoMo?" rather than "What was this for?", because it can't be a shop.
   The same goes for the other rail words we already list ("Hubtel Wallet", "ABSA BANK" and similar).
4. **Only equal amounts at a similar time.** Never enough alone. Ask.

Alfred never guesses from equal amounts. It learns only from a yes, a proven pair, or a correction.

## Decision order for each new text

1. **Repeat check.** Same transaction ID means the same text. A text with no ID counts as a repeat only if its wording matches within 10 minutes. Today a no-ID text with no balance and no date collides forever. That is the bug that dropped the 8:24 Hubtel text.
2. **Other side of a transfer** (clues above). This now runs *before* hand-told matching, so a transfer can't be swallowed by an entry told the day before.
3. **Hold.** Any text that could be a transfer side waits up to 3 minutes for its other side, unseen: a side of a known route, a rail-name credit ("Credit.Inv"), or money sent to a bank/wallet name. It is released by whichever comes first: the other side arriving, a one-off timer, or the person opening the app (so a held text is never missing when they look; at that point it shows settled or with the question).
4. **Hand-told match.** Only for entries told after the money moved, or at most 3 hours before.
5. **Payee rules,** or ask what it was for.

## What Alfred remembers

- **Learned routes** (new `transfer_routes` table): owner, from-source, to-source, the rail name seen on the receiving side, when it was learned and how (`yes`, `proven`), last used.
- **"No" answers:** that exact pair is never joined again (this already exists as `transferRejections`). Two "No"s on the same route stop it being suggested.
- **Corrections:** splitting a joined transfer removes that route.

## Steps (each ends in a check)

1. **Repair the 8:23/8:24 records on staging.** Store the 8:24 Hubtel side and join it with the 8:23 MoMo credit (ext 95448152230) as one Hubtel → MoMo transfer. Check: Activity shows one transfer and no income.
2. **Time-limited repeat check** for texts with no ID. Check: a test where two identical no-ID texts arrive 20 minutes apart keeps both.
3. **Transfer check before hand-told matching.** Check: the existing day-before test, plus the same with arrival orders swapped.
4. **Question wording.** "Did you move GH₵X from A to your B?" / Yes, I moved it / No. A rail-name credit that is alone asks the shorter "to your MoMo?" form. Check: the card test.
5. **Learned routes.** Saved on yes or proof, used silently, removed on correction. Check: tests for second time no question, after No keeps asking, after split asks again.
6. **Hold, then show once.** Possible transfer sides are held unseen and released settled. Check: MoMo Credit.Inv first, Hubtel 1 minute later, in both orders: Chat and Activity show nothing in between, then exactly one card and one transfer, no question, no push before it. Rail credit alone: after 3 minutes one card with "Did you move…?". Shop payment: shows at once.
7. **Remove the undo path.** The first side is no longer logged and then deleted ("released" in `pairAutomationTransfers`), so that code goes. Check: the replay test.
8. **Replay test.** Real wordings (MoMo, Hubtel, Absa; with and without fee and ID) in every arrival order must end in the same ledger state. Check: all orders pass.
9. **Ship to staging, then a live phone check:** Hubtel → MoMo GH₵1, MoMo → Absa, and a real Hubtel payment from someone else.

## Open questions

- The timer: the app has only one daily cron today. I'd use a one-off scheduled run per held text (Vercel Schedules), with opening the app as the backup. If that isn't available on the plan, opening the app plus the next incoming text release it, and the push waits until then.

- If one side of a known route never arrives (the text was missed), log the side that did arrive as a transfer anyway, or ask? I'd log it as a transfer, since the route is known.
- A Settings list of learned routes with Remove needs a Figma design first. It's out until it's designed.

## Cost

No model calls are added. Everything here is rules and stored routes.
