import { createSupabaseAccountDirectory } from "@/lib/accounts/supabase-directory";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { ingestPreparedBankText, prepareBankText, type IngestOutcome } from "@/lib/bank/ingest";
import { holdOrWait, logOvernight, releaseDueHolds } from "@/lib/bank/holds";
import { redrawNotices, separateNotices } from "@/lib/bank/notices";
import { changeReason, NOT_CHANGEABLE, reasonNow, type ReasonNow } from "@/lib/bank/change-reason";
import { announceOutcomes } from "@/lib/bank/notify";
import { cardActions, type CardActions } from "@/lib/bank/card-actions";
import { maskLongDigits } from "@/lib/bank/sms-filter";
import { sourceName } from "@/lib/bank/source-name";
import { createUnknownTextReader } from "@/lib/bank/read-unknown";
import { ownerOfIngestKey } from "@/lib/bank/ingest-keys";
import { createSupabaseBankStore, sentAmount, type BankMessage } from "@/lib/bank/store";
import type { SupabaseSettings, UserProfile } from "@/lib/config";
import { AUTOMATIC_CATEGORY } from "@/lib/finance/categories";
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

export async function ownerForToken(settings: SupabaseSettings, token: string): Promise<{ profile: UserProfile; testMode: boolean } | null> {
  if (!/^alf_[A-Za-z0-9_-]{20,64}$/.test(token.trim())) return null;
  const row = await ownerOfIngestKey(settings, token.trim());
  const profile = row ? await createSupabaseAccountDirectory(settings).loadOwner(row.ownerId) : null;
  return profile && row ? { profile, testMode: row.testMode } : null;
}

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
  const prepared = await prepareBankText(deps, profile, text, options);
  if (prepared.parsed.length === 0) return { outcomes: [], duplicates: 0, found: 0, durableMessageIds: [] };
  return withBankIngestTransaction(settings, profile.profileId, async () => {
    if (options.channel === "shortcut") await releaseDueHolds(deps, profile);
    const result = await ingestPreparedBankText(deps, profile, prepared, options);
    const fresh = result.outcomes.filter((outcome) => ["payment", "transfer_own"].includes(outcome.message.kind) && ["needs_label", "transfer"].includes(outcome.message.status)).map((outcome) => outcome.message.id);
    const automatic = options.channel === "shortcut";
    const reopened = automatic ? await reopenAutomaticPeers(settings, deps, profile.profileId, fresh) : new Map<string, string>();
    const pairedIds = await reconcileNewOwnTransfers(settings, profile, fresh);
    if (automatic) {
      const unpaired = fresh.filter((id) => !pairedIds.has(id));
      const { paired, released } = await pairAutomationTransfers(deps.bank, profile.profileId, unpaired, await loggedLateSides(settings, profile.profileId, unpaired));
      for (const id of paired) pairedIds.add(id);
      for (const transactionId of released) await deps.ledger.updateTransaction(profile.profileId, transactionId, { status: "deleted" });
    }
    for (const outcome of result.outcomes) {
      if (!pairedIds.has(outcome.message.id)) continue;
      const current = await deps.bank.getMessage(profile.profileId, outcome.message.id);
      if (current?.kind === "transfer_own" && current.status === "transfer") {
        outcome.message = current; outcome.outcome = "transfer";
      }
    }
    if (automatic) {
      for (const outcome of result.outcomes) {
        if (outcome.outcome !== "needs_label" || outcome.message.kind !== "payment") continue;
        const current = await deps.bank.getMessage(profile.profileId, outcome.message.id);
        if (current?.status === "needs_label" && current.kind === "payment") Object.assign(outcome, await holdOrWait(deps, profile, current));
      }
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

export async function releaseHeldTexts(settings: SupabaseSettings, profile: UserProfile): Promise<number> {
  const bank = createSupabaseBankStore(settings);
  const due = await query<{ id: string }>(settings, "select id::text from public.bank_messages where owner_id=$1::uuid and held_until is not null and held_until<=now() limit 1", [profile.profileId]);
  if (!due.length) return 0;
  const deps = { bank, ledger: createSupabaseFinanceStore(settings), loans: createSupabaseLoanStore(settings), now: new Date(), createId: newTransactionId };
  return withBankIngestTransaction(settings, profile.profileId, () => releaseDueHolds(deps, profile));
}

const OVERNIGHT_SQL = `from public.bank_messages b join public.profiles p on p.id=b.owner_id
  join pg_timezone_names z on z.name=p.timezone
  where b.channel='shortcut' and b.kind='payment' and b.status='needs_label'
    and ((b.created_at at time zone z.name)::date < (now() at time zone z.name)::date
      or b.transaction_id is not null and b.held_until is null and exists(select 1 from public.transactions t where t.owner_id=b.owner_id and t.status='active'
        and t.type=case b.direction when 'out' then 'expense' else 'income' end and t.currency=b.currency and t.amount=b.amount and t.created_at>b.created_at
        and t.transaction_date between (b.occurred_at at time zone z.name)::date-1 and (b.occurred_at at time zone z.name)::date+1 and t.source_update_id not like 'bank:%'
        and not exists(select 1 from public.bank_messages other where other.owner_id=b.owner_id and t.transaction_id in (other.transaction_id,other.fee_transaction_id))))`;

export async function logOvernightTexts(settings: SupabaseSettings, profile: UserProfile): Promise<number> {
  const due = await query<{ id: string }>(settings, `select b.id::text ${OVERNIGHT_SQL} and b.owner_id=$1::uuid limit 1`, [profile.profileId]);
  if (!due.length) return 0;
  const deps = { bank: createSupabaseBankStore(settings), ledger: createSupabaseFinanceStore(settings), loans: createSupabaseLoanStore(settings), now: new Date(), createId: newTransactionId };
  const logged = await withBankIngestTransaction(settings, profile.profileId, async () => (await releaseDueHolds(deps, profile), logOvernight(deps, profile)));
  await redrawNotices(settings, profile.profileId, logged.map((message) => message.id));
  return logged.length;
}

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

export type TextRef = { bankMessageId: string } | { transactionId: string };

async function textFor(settings: SupabaseSettings, ownerId: string, ref: TextRef): Promise<BankMessage | null> {
  const id = "bankMessageId" in ref ? ref.bankMessageId
    : (await query<{ id: string }>(settings, "select id::text from public.bank_messages where owner_id=$1::uuid and transaction_id::text=$2 order by status='matched' limit 1", [ownerId, ref.transactionId]))[0]?.id;
  return id ? createSupabaseBankStore(settings).getMessage(ownerId, id) : null;
}

async function linkedToAccounts(settings: SupabaseSettings, ownerId: string, message: BankMessage): Promise<boolean> {
  if (message.kind !== "transfer_own") return false;
  const rows = await query<{ linked: boolean }>(settings, `select exists(select 1 from public.accounting_states s
    cross join lateral jsonb_array_elements(coalesce(s.state->'transfers','[]'::jsonb)) l(value)
    where s.owner_id=$1::uuid and $2 in (l.value->'outgoing'->>'movementId',l.value->'incoming'->>'movementId')) as linked`, [ownerId, `bank:${message.id}`]);
  return rows[0]?.linked === true;
}

export type TextStory = { reason: ReasonNow | null; bankMessageId: string | null; always: NonNullable<CardActions["always"]> | null; source: { label: string; text: string } | null };
export const NO_TEXT: TextStory = { reason: null, bankMessageId: null, always: null, source: null };

export async function readTextStory(settings: SupabaseSettings, profile: UserProfile, ref: TextRef): Promise<TextStory> {
  const ownerId = profile.profileId, message = await textFor(settings, ownerId, ref);
  if (!message) return NO_TEXT;
  const [linked, actions] = await Promise.all([linkedToAccounts(settings, ownerId, message), cardActions(settings, profile, [message.id])]);
  return {
    reason: linked ? null : await reasonNow(createSupabaseFinanceStore(settings), ownerId, message),
    bankMessageId: message.id,
    always: actions.get(message.id)?.always ?? null,
    source: { label: sourceName(message.source), text: maskLongDigits(message.raw) },
  };
}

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

function unknownReader(database: SupabaseSettings) {
  try {
    return createUnknownTextReader(getStudioSettings().ai, undefined, database);
  } catch {
    return null;
  }
}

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
