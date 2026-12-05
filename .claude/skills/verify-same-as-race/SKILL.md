---
name: verify-same-as-race
description: Check every order of events around Chat's "Same one / Separate payment" answer (a tap racing a new bank text, a double tap, a tap that dies halfway) against the ledger's promises, by running the real code on memory stores. Use after any change to lib/bank/lookalikes.ts (findLookalike, answerLookalike), lib/bank/service.ts ingestBankMessages or its reopen/logged-late queries, lib/bank/automation-transfers.ts (pairAutomationTransfers, automationTransferPairs), answerSameAs in lib/studio/handle.ts, or how MemoryBankStore/createSupabaseBankStore updateMessage or the finance stores' updateTransaction behave. Never calls a model or a database.
---

# Verify the Same one race

When an automation text may repeat an earlier one, Chat asks "Is this the same payment as …?" or "Is this the other side of …?" with Same one and Separate payment. `answerLookalike` (lib/bank/lookalikes.ts) settles the tap with separate awaited store calls. It holds no lock and no DB transaction (lib/studio/handle.ts `answerSameAs` passes the plain stores). A new bank text can be filed between those calls, the person can tap twice, and the request can die between two writes. This check runs every order of those events within a small bound and checks four promises after each one.

## Run it

```bash
npx vitest run --config verification/same-as-race/vitest.config.mts --silent=false
```

It takes about 10 seconds and prints, for each scenario, how many schedules it ran and the shortest counterexample for each broken promise. It is not part of `npm test`: the root vitest config only picks up `tests/`.

## The promises

Names: **E** is the earlier text, **L** the late text Chat asks about, **N** a new text that arrives while the question is open. All three are shortcut texts for GH₵25.00.

1. **consistency**. Every bank message's `transactionId` and `feeTransactionId` point to an active ledger entry, and every active entry made from a bank text is referenced by exactly one message. Harm: a payment shows as logged but is missing from totals, or counts with no text behind it.
2. **count-once**. After a Same one tap completes, the payment counts once: one active entry between E and L for the same payment texted twice, and both sides become own money for two sides of one move. With only Separate payment, both keep their entries. A side that N proved is own money counts zero. Harm: a payment counted twice, or a real payment dropped.
3. **own-money**. A text that ends as own money (`transfer_own`/`transfer`) has no active entry of its own. Harm: money moved between the person's own accounts shows as spending or income.
4. **one-other-side**. A text that ends as own money is the other side of at most one other own-money text. Harm: one credit cancels two debits, so a real payment disappears from spending.

## Bound and model

Two fixtures, in `verification/same-as-race/harness.ts`:
- **same-direction**: E and L are the same MoMo payment texted five hours apart. N is the Absa credit for L a minute later, which the rail bridge pairs (automation-transfers.ts `railBridge`).
- **opposite-direction**: E is an Absa debit, L a MoMo Credit.Inv credit five hours later. N is a GCB debit a minute after L, which the rail bridge pairs with L.

Scenarios per fixture, in `verification/same-as-race/scenarios.ts`: two taps plus N (Same+Same, Same+Separate, Separate+Separate); one tap that may die before any of its store calls, alone, with N, or with a second tap. A dead tap is followed either by nothing or by a retry tap. At most one death per run.

- **Real code**: `answerLookalike` and `findLookalike`, `pairAutomationTransfers` and `automationTransferPairs`, `logAutomatically`, on `MemoryBankStore` and `MemoryFinanceStore`.
- **Yield points**: every store call a tap makes (`getMessage`, `listBetween`, `updateTransaction`, `updateMessage`). Each runs as one step.
- **N is one atomic step**. `ingestBankMessages` (service.ts) runs it inside `withBankIngestTransaction` (lib/supabase/connection.ts): one DB transaction plus a per-owner advisory lock. The harness reproduces service.ts lines 50-88 for one fresh text in `ingestNewText`.
- **Mirrored, not run**: the SQL in `reopenAutomaticPeers` and `loggedLateSides` (service.ts) is copied into `loggedSides`, with `sentAmount` from lib/bank/store.ts. `reconcileNewOwnTransfers` is left out because it pairs only through saved accounts, and the fixtures have none. `prepareBankText`/`ingestPreparedBankText` are left out too: N is inserted the way they leave an unexplained shortcut payment (`payment`/`needs_label`).

## Not covered

- Real Postgres. Locking, the advisory lock and READ COMMITTED isolation are assumed, not checked. The model is right only if a statement from a tap sees N's transaction either entirely or not at all.
- `createSupabaseFinanceStore().updateTransaction` is a select followed by an update (lib/supabase/finance-store.ts). The model treats it as one step.
- `answerSameAs`'s own `findLookalike` call before `answerLookalike` (a read only), Chat messages, and the question's buttons.
- Fees, more than one earlier candidate (Chat offers up to three), saved accounts, and more than three actors or one death.
- If the SQL in service.ts changes, `loggedSides` must change with it by hand. Nothing checks that the two agree.

## Current findings

`FINDINGS` in `same-as-race.test.ts` lists them. The test fails if one goes away, so remove the entry when a fix lands.

- **consistency, when a tap dies**. `answerLookalike` deletes L's entry, then updates L. If the request dies between the two, L stays `recorded` and points to a deleted entry. Steps: tapA `bank.getMessage(L)`, tapA `bank.listBetween`, tapA `ledger.updateTransaction(L's entry, deleted)`, then tapA dies before `bank.updateMessage(L, …)`. The same happens on the opposite-direction path. A retry tap repairs it, because L still counts and the question is still open.
- **one-other-side, with no race at all**. After Same one marks L and E as `transfer_own`/`transfer`, N arrives and `pairAutomationTransfers` pairs N with L too. `open` in automation-transfers.ts treats every unmatched-looking `transfer_own`/`transfer` text as open, and nothing records that L is already E's other side. The only competitor check (`sidesOfOne(E, L)`) fails because E and L had no proof in the texts, which is exactly why Chat asked. Result: L, E and N are all own money, and one of the two GH₵25.00 debits drops out of spending.

## Is it a real bug or the harness?

Read the counterexample's steps against the code. Each step names the actor and the store call it is about to make.
- If every step is a call the code really makes in that order, and N's step matches service.ts, it is real. Report it with the steps. Do not loosen the property.
- If `buildWorld` throws "Chat would not ask about L and E", the fixture no longer opens a question under the new `findLookalike`. That is a harness problem: adjust the fixture texts so the question opens again.
- If N's step does something service.ts no longer does (a new step, a changed query), `ingestNewText` or `loggedSides` is stale. Fix the harness first, then rerun.
- If a property fails only because the code's intended behavior changed (for example Same one now records a pair link), update the property's check in `violations` and say why in the PR.

## Updating for intended changes

- New store calls in `answerLookalike` become yield points automatically, through the `gated` proxy.
- A new step in `ingestBankMessages`: add it to `ingestNewText` with a `service.ts:<line>` comment.
- A fix for a finding: remove its entry from `FINDINGS`, rerun, and confirm the scenario passes.
- If a mutation in `MUTATIONS` stops failing, the property lost its teeth. Find out why before you change anything else.
- A new property: add it to `PROPERTIES` and `violations`, and add a mutation that breaks it where the real code keeps it.

## Each property can fail

The `each property can fail` block runs broken variants of the tap by rewriting its store calls. Each one must break its property in a scenario where the real code keeps it:
- Same one deletes the entry but never updates the message: breaks **consistency**.
- Same one writes nothing but still replies "Got it": breaks **count-once**.
- The earlier side keeps its entry when both become own money: breaks **own-money**.

**one-other-side** has no mutation. The finding above is its failing case, and the opposite-direction "tap may die + second tap" scenario, which has no N, passes it. Once the finding is fixed, add a mutation for it.

## Coverage record

| Check | Covers |
| --- | --- |
| consistency, count-once, own-money | lib/bank/lookalikes.ts `findLookalike`, `answerLookalike`; lib/studio/handle.ts `answerSameAs` (store wiring only) |
| N arrives (all four) | lib/bank/service.ts `ingestBankMessages` lines 50-88, `reopenAutomaticPeers`, `loggedLateSides` (mirrored); lib/bank/automation-transfers.ts `pairAutomationTransfers`, `automationTransferPairs`, `sidesOfOne`, `open`; lib/bank/ingest.ts `logAutomatically` |
| store semantics | lib/bank/store.ts `MemoryBankStore` (`updateMessage`, `getMessage`, `listBetween`, `insertMessage`); lib/finance/memory-store.ts `updateTransaction`, `appendTransaction` |
| one-other-side | the same as N arrives, plus `answerLookalike`'s opposite-direction branch |

Last in sync at commit `e62621078f15931c816b72c4fc8a0d31ecd2290f`.

Before you move that commit forward, run `git diff e62621078f15931c816b72c4fc8a0d31ecd2290f -- lib/bank/lookalikes.ts lib/bank/service.ts lib/bank/automation-transfers.ts lib/bank/ingest.ts lib/bank/store.ts lib/finance/memory-store.ts lib/studio/handle.ts`. Then confirm that the harness still describes every changed line it covers, and rerun the check.
