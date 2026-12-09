import { createSupabaseAccountDirectory } from "@/lib/accounts/supabase-directory";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { AUTOMATIC_CATEGORY, ingestPreparedBankText, prepareBankText, type IngestOutcome } from "@/lib/bank/ingest";
import { holdOrWait, logOvernight, releaseDueHolds } from "@/lib/bank/holds";
import { redrawNotices, separateNotices } from "@/lib/bank/notices";
import { changeReason, NOT_CHANGEABLE, reasonNow, type ReasonNow } from "@/lib/bank/change-reason";
import { announceOutcomes } from "@/lib/bank/notify";
import { createUnknownTextReader } from "@/lib/bank/read-unknown";
import { ownerOfIngestKey } from "@/lib/bank/ingest-keys";
import { createSupabaseBankStore, sentAmount, type BankMessage } from "@/lib/bank/store";
import type { SupabaseSettings, UserProfile } from "@/lib/config";
import { newTransactionId } from "@/lib/finance/ids";
import { createSupabasePeopleStore } from "@/lib/people/store";
import { createSupabaseLoanStore } from "@/lib/finance/loans";
import { createSupabaseFinanceStore } from "@/lib/supabase/finance-store";
import { query, withBankIngestTransaction } from "@/lib/supabase/connection";
import { createTelegramClient } from "@/lib/telegram/client";
import { getStudioSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { reconcileNewOwnTransfers } from "@/lib/bank/own-transfers";
import { pairAutomationTransfers } from "@/lib/bank/automation-transfers";

/** The person a forwarding secret belongs to, if it's valid, and whether their texts are only being tested. */
export async function ownerForToken(settings: SupabaseSettings, token: string): Promise<{ profile: UserProfile; testMode: boolean } | null> {
  if (!/^alf_[A-Za-z0-9_-]{20,64}$/.test(token.trim())) return null;
  // The current key, or one Copy my key replaced, so a shortcut already on the phone keeps working.
  const row = await ownerOfIngestKey(settings, token.trim());
  const profile = row ? await createSupabaseAccountDirectory(settings).loadOwner(row.ownerId) : null;
  return profile && row ? { profile, testMode: row.testMode } : null;
}

/** Reads bank text for one person and files what it can. Announcing is separate: see announceWhenQuiet. */
export async function ingestBankMessages(
  settings: SupabaseSettings,
  profile: UserProfile,
  text: string,
  options: { channel: BankMessage["channel"]; sender?: string | null; receivedAt?: Date },
): Promise<{ outcomes: IngestOutcome[]; duplicates: number; found: number; durableMessageIds: string[] }> {
  const deps = {
    bank: createSupabaseBankStore(settings),
    ledger: createSupabaseFinanceStore(settings),
    loans: createSupabaseLoanStore(settings),
    now: new Date(),
    createId: newTransactionId,
    readUnknown: unknownReader(settings),
  };
  // The unfamiliar-bank reader can call an external model. Finish that before
  // acquiring a database connection or holding an owner lock.
  const prepared = await prepareBankText(deps, profile, text, options);
  if (prepared.parsed.length === 0) return { outcomes: [], duplicates: 0, found: 0, durableMessageIds: [] };
  return withBankIngestTransaction(settings, profile.profileId, async () => {
    // Texts held earlier whose wait is over are settled first, so a new text never pairs with a stale hold by accident.
    if (options.channel === "shortcut") await releaseDueHolds(deps, profile);
    const result = await ingestPreparedBankText(deps, profile, prepared, options);
    const fresh = result.outcomes.filter((outcome) => ["payment", "transfer_own"].includes(outcome.message.kind) && ["needs_label", "transfer"].includes(outcome.message.status) && !outcome.message.transactionId).map((outcome) => outcome.message.id);
    const automatic = options.channel === "shortcut";
    // A leg the automation already logged may be the other half of this transfer: open it again so the two can pair.
    const reopened = automatic ? await reopenAutomaticPeers(settings, deps, profile.profileId, fresh) : new Map<string, string>();
    const pairedIds = await reconcileNewOwnTransfers(settings, profile, fresh);
    // Without saved accounts, the automation's texts can still prove both sides of a transfer on their own.
    if (automatic) {
      const unpaired = fresh.filter((id) => !pairedIds.has(id));
      const { paired, released } = await pairAutomationTransfers(deps.bank, profile.profileId, unpaired, await loggedLateSides(settings, profile.profileId, unpaired));
      for (const id of paired) pairedIds.add(id);
      // A side logged hours earlier as money in or out was the person's own money after all.
      for (const transactionId of released) await deps.ledger.updateTransaction(profile.profileId, transactionId, { status: "deleted" });
    }
    // Return the committed classification, including a pair recognized when the second leg arrived.
    for (const outcome of result.outcomes) {
      if (!pairedIds.has(outcome.message.id)) continue;
      const current = await deps.bank.getMessage(profile.profileId, outcome.message.id);
      if (current?.kind === "transfer_own" && current.status === "transfer") {
        outcome.message = current; outcome.outcome = "transfer";
      }
    }
    if (automatic) {
      // What may be one side of a transfer waits for its other side; whatever is still unexplained
      // waits for the person to say what it was for, until midnight.
      for (const outcome of result.outcomes) {
        if (outcome.outcome !== "needs_label" || outcome.message.kind !== "payment") continue;
        const current = await deps.bank.getMessage(profile.profileId, outcome.message.id);
        if (current?.status === "needs_label" && current.kind === "payment" && !current.transactionId) Object.assign(outcome, await holdOrWait(deps, profile, current));
      }
      // A reopened leg that didn't pair after all goes back to how it was logged.
      for (const [messageId, transactionId] of reopened) {
        const current = await deps.bank.getMessage(profile.profileId, messageId);
        if (current?.status !== "needs_label") continue;
        await deps.ledger.updateTransaction(profile.profileId, transactionId, { status: "active" });
        await deps.bank.updateMessage(profile.profileId, messageId, { status: "recorded", transactionId });
      }
    }
    return result;
  });
}

/**
 * Settles held texts whose wait is over, then writes their notices. Runs when
 * the wait ends, when the next text arrives, and when the person opens Chat.
 */
export async function releaseHeldTexts(settings: SupabaseSettings, profile: UserProfile): Promise<number> {
  const bank = createSupabaseBankStore(settings);
  const due = await query<{ id: string }>(settings, "select id::text from public.bank_messages where owner_id=$1::uuid and held_until is not null and held_until<=now() limit 1", [profile.profileId]);
  if (!due.length) return 0;
  const deps = { bank, ledger: createSupabaseFinanceStore(settings), loans: createSupabaseLoanStore(settings), now: new Date(), createId: newTransactionId };
  return withBankIngestTransaction(settings, profile.profileId, () => releaseDueHolds(deps, profile));
}

/** Automation texts still waiting from before today, in the person's own time zone. */
const OVERNIGHT_SQL = `from public.bank_messages b join public.profiles p on p.id=b.owner_id
  join pg_timezone_names z on z.name=p.timezone
  where b.channel='shortcut' and b.kind='payment' and b.status='needs_label' and b.transaction_id is null
    and (b.created_at at time zone z.name)::date < (now() at time zone z.name)::date`;

/**
 * Logs the person's automation texts still waiting from before their midnight
 * as Alfred's best guess, then draws their cards in Chat again so they read
 * Logged. Runs every minute from the scheduled dispatcher and when Chat opens.
 * Returns how many it logged.
 */
export async function logOvernightTexts(settings: SupabaseSettings, profile: UserProfile): Promise<number> {
  const due = await query<{ id: string }>(settings, `select b.id::text ${OVERNIGHT_SQL} and b.owner_id=$1::uuid limit 1`, [profile.profileId]);
  if (!due.length) return 0;
  const deps = { bank: createSupabaseBankStore(settings), ledger: createSupabaseFinanceStore(settings), loans: createSupabaseLoanStore(settings), now: new Date(), createId: newTransactionId };
  // A hold whose wait is over is settled first, so it's swept like any other waiting text.
  const logged = await withBankIngestTransaction(settings, profile.profileId, async () => (await releaseDueHolds(deps, profile), logOvernight(deps, profile)));
  await redrawNotices(settings, profile.profileId, logged.map((message) => message.id));
  return logged.length;
}

/** Everyone's overnight sweep, for the scheduled dispatcher. One person failing never stops the rest. */
export async function logAllOvernightTexts(settings: SupabaseSettings, deadlineAt = Date.now() + 10_000): Promise<number> {
  const owners = await query<{ owner_id: string }>(settings, `select distinct b.owner_id::text ${OVERNIGHT_SQL} limit 50`);
  const directory = createSupabaseAccountDirectory(settings);
  let logged = 0;
  for (const { owner_id } of owners) {
    if (Date.now() >= deadlineAt) break;
    const profile = await directory.loadOwner(owner_id).catch(() => null);
    if (profile) logged += await logOvernightTexts(settings, profile).catch((error) => (logError("bank_overnight", error), 0));
  }
  return logged;
}

/** Which text a Chat card or an Activity entry stands for: the text itself, or the entry it was logged as. */
export type TextRef = { bankMessageId: string } | { transactionId: string };

async function textFor(settings: SupabaseSettings, ownerId: string, ref: TextRef): Promise<BankMessage | null> {
  const id = "bankMessageId" in ref ? ref.bankMessageId
    : (await query<{ id: string }>(settings, "select id::text from public.bank_messages where owner_id=$1::uuid and transaction_id::text=$2 limit 1", [ownerId, ref.transactionId]))[0]?.id;
  return id ? createSupabaseBankStore(settings).getMessage(ownerId, id) : null;
}

/** A transfer linked to the person's saved accounts is changed with those accounts, not here. */
async function linkedToAccounts(settings: SupabaseSettings, ownerId: string, message: BankMessage): Promise<boolean> {
  if (message.kind !== "transfer_own") return false;
  const rows = await query<{ linked: boolean }>(settings, `select exists(select 1 from public.accounting_states s
    cross join lateral jsonb_array_elements(coalesce(s.state->'transfers','[]'::jsonb)) l(value)
    where s.owner_id=$1::uuid and $2 in (l.value->'outgoing'->>'movementId',l.value->'incoming'->>'movementId')) as linked`, [ownerId, `bank:${message.id}`]);
  return rows[0]?.linked === true;
}

/** What a text logged on its own was filed as, for its "What was this?" choices; null when it can't be changed here. */
export async function readTextReason(settings: SupabaseSettings, ownerId: string, ref: TextRef): Promise<ReasonNow | null> {
  const message = await textFor(settings, ownerId, ref);
  if (!message || await linkedToAccounts(settings, ownerId, message)) return null;
  return reasonNow(createSupabaseFinanceStore(settings), ownerId, message);
}

/**
 * Changes what a text logged on its own was, under the same lock as arriving
 * texts so a text pairing at that moment can't race it, then draws its Chat
 * card again, and a card of its own for any other side it came apart from.
 */
export async function changeTextReason(settings: SupabaseSettings, profile: UserProfile, ref: TextRef, choice: string): Promise<{ ok: boolean; text: string }> {
  const ownerId = profile.profileId;
  const deps = { bank: createSupabaseBankStore(settings), ledger: createSupabaseFinanceStore(settings), loans: createSupabaseLoanStore(settings), now: new Date(), createId: newTransactionId };
  const result = await withBankIngestTransaction(settings, ownerId, async () => {
    const message = await textFor(settings, ownerId, ref);
    if (!message || await linkedToAccounts(settings, ownerId, message)) return { ok: false as const, text: NOT_CHANGEABLE };
    return changeReason(deps, profile, message.id, choice);
  });
  if (result.ok) {
    await separateNotices(settings, ownerId, result.redraw)
      .then(() => redrawNotices(settings, ownerId, result.redraw))
      .catch((error) => logError("bank_notice_redraw", error));
  }
  return { ok: result.ok, text: result.text };
}

/**
 * Automation legs logged as money in or money out within ten minutes of a new
 * opposite leg of the same amount (less any fee). Each is reopened, its entry
 * set aside, so transfer pairing can see it. Returns message id → entry id.
 */
async function reopenAutomaticPeers(
  settings: SupabaseSettings,
  deps: { bank: ReturnType<typeof createSupabaseBankStore>; ledger: ReturnType<typeof createSupabaseFinanceStore> },
  ownerId: string,
  freshIds: string[],
): Promise<Map<string, string>> {
  if (freshIds.length === 0) return new Map();
  const rows = await query<{ id: string; transaction_id: string }>(settings, `select b.id::text, b.transaction_id::text from public.bank_messages b
    join public.transactions t on t.owner_id=b.owner_id and t.transaction_id::text=b.transaction_id::text
    where b.owner_id=$1::uuid and b.channel='shortcut' and b.kind='payment' and b.status='recorded' and t.status='active' and t.category=any($3::text[])
      and exists(select 1 from public.bank_messages p where p.owner_id=$1::uuid and p.id=any($2::uuid[]) and p.currency=b.currency and p.direction<>b.direction
        and ${sentAmount("b", "p")} and b.occurred_at between p.occurred_at-interval '10 minutes' and p.occurred_at+interval '10 minutes')`,
    [ownerId, freshIds, Object.values(AUTOMATIC_CATEGORY)]);
  for (const row of rows) {
    await deps.ledger.updateTransaction(ownerId, row.transaction_id, { status: "deleted" });
    await deps.bank.updateMessage(ownerId, row.id, { status: "needs_label", transactionId: null });
  }
  return new Map(rows.map((row) => [row.id, row.transaction_id]));
}

/**
 * Automation texts logged as money in or money out up to a day either side of
 * a new opposite text of the same amount (less any fee): its other side may
 * have texted late. Returns message id → entry id.
 */
async function loggedLateSides(settings: SupabaseSettings, ownerId: string, freshIds: string[]): Promise<Map<string, string>> {
  if (freshIds.length === 0) return new Map();
  const rows = await query<{ id: string; transaction_id: string }>(settings, `select b.id::text, b.transaction_id::text from public.bank_messages b
    join public.transactions t on t.owner_id=b.owner_id and t.transaction_id::text=b.transaction_id::text
    where b.owner_id=$1::uuid and b.channel='shortcut' and b.kind='payment' and b.status='recorded' and t.status='active' and t.category=any($3::text[])
      and exists(select 1 from public.bank_messages p where p.owner_id=$1::uuid and p.id=any($2::uuid[]) and p.currency=b.currency and p.direction<>b.direction
        and ${sentAmount("b", "p")} and b.occurred_at between p.occurred_at-interval '24 hours' and p.occurred_at+interval '24 hours')`,
    [ownerId, freshIds, Object.values(AUTOMATIC_CATEGORY)]);
  return new Map(rows.map((row) => [row.id, row.transaction_id]));
}

/** The model reader for unfamiliar banks, or null when Claude isn't configured. */
function unknownReader(database: SupabaseSettings) {
  try {
    return createUnknownTextReader(getStudioSettings().ai, undefined, database);
  } catch {
    return null;
  }
}

/** How long a burst of forwarded texts must go quiet before Alfred sums it up. */
export const ANNOUNCE_QUIET_MS = 6_000;

function outcomeOf(message: BankMessage, filed: Map<string, { category: string; chipIn: boolean; refund: boolean }>, invested: Map<string, string>): IngestOutcome {
  const settled = ["needs_label", "recorded", "matched", "transfer", "loan", "skipped", "invested"] as const;
  const outcome = settled.find((status) => status === message.status) ?? "recorded";
  const transaction = message.transactionId ? filed.get(message.transactionId) : undefined;
  return {
    message,
    outcome,
    category: message.status === "invested" ? invested.get(message.id) ?? "an investment" : transaction?.category,
    chipIn: transaction?.chipIn,
    refund: transaction?.refund,
    feeRecorded: Boolean(message.feeTransactionId),
  };
}

/**
 * Waits for forwarded texts to stop arriving, then tells the person about all
 * of them in one Telegram message. Every request schedules this; only the one
 * that finds the burst finished claims and announces it.
 */
export async function announceWhenQuiet(
  settings: SupabaseSettings,
  profile: UserProfile,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<void> {
  await wait(ANNOUNCE_QUIET_MS + 500);
  const bank = createSupabaseBankStore(settings);
  const claimed = (await bank.claimUnannounced(profile.profileId, ANNOUNCE_QUIET_MS)).filter(message=>!["not_completed","returned"].includes(message.status));
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (claimed.length === 0 || !token) return;
  const ids = claimed.map((item) => item.transactionId).filter((id): id is string => Boolean(id));
  const rows = ids.length
    ? await query<{ transaction_id: string; category: string; chip_in: boolean; refund: boolean }>(
        settings,
        "select transaction_id::text, category, amount < 0 as chip_in, description like 'Refund · %' as refund from public.transactions where owner_id = $1::uuid and transaction_id::text = any($2::text[])",
        [profile.profileId, ids],
      )
    : [];
  const filed = new Map(rows.map((row) => [row.transaction_id, { category: row.category, chipIn: row.chip_in && !row.refund, refund: row.refund }]));
  // Which investment each payment went into, by the bank message it came from.
  const investedIds = claimed.filter((item) => item.status === "invested").map((item) => item.id);
  const investedRows = investedIds.length
    ? await query<{ bank_message_id: string; name: string }>(
        settings,
        `select c.bank_message_id::text, i.name from public.investment_contributions c join public.investments i on i.id = c.investment_id
         where c.owner_id = $1::uuid and c.bank_message_id::text = any($2::text[])`,
        [profile.profileId, investedIds],
      )
    : [];
  const invested = new Map(investedRows.map((row) => [row.bank_message_id, row.name]));
  await announceOutcomes(
    {
      settings,
      bank,
      loans: createSupabaseLoanStore(settings),
      people: createSupabasePeopleStore(settings),
      telegram: createTelegramClient(token),
      messages: createSupabaseMessageLog(settings),
      profile,
      now: new Date(),
    },
    claimed.map((message) => outcomeOf(message, filed, invested)),
  );
}
