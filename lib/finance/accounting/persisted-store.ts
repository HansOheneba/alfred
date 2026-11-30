import type { SupabaseSettings } from "../../config";
import { listAccountingBankMessages, listBankTransferWindow, type BankMessage, type BankTransferWindow } from "../../bank/store";
import { listRawTransactions } from "../../supabase/finance-store";
import { query } from "../../supabase/connection";
import { loadAccountRules } from "../../account-rules/store";
import { applyAccountRules } from "../../account-rules/matcher";
import { loadImportedTransferProviders, type ImportedTransferProviders } from "../../bank/imported-account-providers";
import type { TransactionRecord } from "../types";
import { actionFingerprint, applyAccountingAction } from "./reducer";
import { hydrateAccountingSources, sourceMovements } from "./sources";
import { AccountingError, emptyAccountingState, type AccountingAction, type AccountingState, type CashMovement } from "./types";
import { readAccountingDisplayCached } from "./display-cache";

export type AccountingResult={state:AccountingState;availability:"ready"|"migration-required";sourceVersion:string|null;rawTransactions:TransactionRecord[];bankMessages?:BankMessage[];transferWindow?:BankTransferWindow;transferProviders?:ImportedTransferProviders};
const FULL_STATE_SQL="select state from public.accounting_states where owner_id=$1::uuid";
/** The empty `before` readers put in place of an undo copy. */
const OMITTED_BEFORE_SQL=`'{"accounts":[],"movements":[],"snapshots":[],"transfers":[],"settlements":[]}'::jsonb`;
// Match browserAccountingState before the JSON crosses the database connection.
// jsonb_set preserves current data and unknown top-level fields; ordinality keeps Undo metadata ordered.
const READ_MODEL_SQL=`select jsonb_set(state, '{audit}', coalesce((
  select jsonb_agg(entry || jsonb_build_object('before',
    '{"accounts":[],"movements":[],"snapshots":[],"transfers":[],"settlements":[]}'::jsonb) order by position)
  from jsonb_array_elements(state->'audit') with ordinality as entries(entry, position)
), '[]'::jsonb)) as state from public.accounting_states where owner_id=$1::uuid`;
async function sourceVersion(settings:SupabaseSettings,ownerId:string) {
  const rows=await query<{version:string}>(settings,"select public.alfred_accounting_source_version($1::uuid) as version",[ownerId]);
  return rows[0].version;
}

/** Does not initialize or migrate tables. Legacy ledgers remain usable before the additive migration. */
export async function loadAccountingState(settings:SupabaseSettings,ownerId:string,providedRaw?:TransactionRecord[],transferPivotIds?:string[],includeImportedProviderFacts=true):Promise<AccountingResult> {
  return loadAccounting(settings,ownerId,providedRaw,transferPivotIds,includeImportedProviderFacts,FULL_STATE_SQL);
}

/** Cached display/reporting reads only. Commands read uncached sources; exports retain complete audit history. */
export async function loadAccountingReadModel(settings:SupabaseSettings,ownerId:string):Promise<AccountingResult> {
  return readAccountingDisplayCached(settings,ownerId,() => loadAccountingProjectionSource(settings,ownerId));
}

/** Worker input only: capture publication baseline BEFORE this complete uncached source read. */
export async function loadAccountingProjectionSource(settings:SupabaseSettings,ownerId:string):Promise<AccountingResult> {
  return loadAccounting(settings,ownerId,undefined,undefined,true,READ_MODEL_SQL);
}

async function loadAccounting(settings:SupabaseSettings,ownerId:string,providedRaw:TransactionRecord[]|undefined,transferPivotIds:string[]|undefined,includeImportedProviderFacts:boolean,stateSql:string):Promise<AccountingResult> {
  const ready=await query<{ready:boolean;portability_ready:boolean;receipts_ready:boolean;provider_summaries_ready:boolean}>(settings,"select to_regclass('public.accounting_states') is not null and to_regprocedure('public.alfred_write_accounting_state(uuid,bigint,text,text,text,jsonb)') is not null as ready, to_regclass('public.imported_finance_sources') is not null as portability_ready, to_regclass('public.finance_import_receipts') is not null as receipts_ready, to_regprocedure('public.alfred_import_provider_facts(uuid,jsonb)') is not null as provider_summaries_ready");
  const availability=ready[0]?.ready ? "ready" : "migration-required";
  const versionBefore=availability==="ready" ? await sourceVersion(settings,ownerId) : null;
  const [saved,raw,messages,imported,rules,transferWindow]=await Promise.all([
    availability==="ready" ? query<{state:AccountingState}>(settings,stateSql,[ownerId]) : Promise.resolve([]),
    // For a source-coherent accounting read, fetch fresh rows inside the two version observations.
    availability==="ready" || !providedRaw ? listRawTransactions(settings,ownerId) : Promise.resolve(providedRaw),
    listAccountingBankMessages(settings,ownerId),
    ready[0]?.portability_ready ? query<{movement:CashMovement}>(settings,"select movement from public.imported_finance_sources where owner_id=$1::uuid order by movement_id",[ownerId]) : Promise.resolve([]),
    loadAccountRules(settings,ownerId),
    transferPivotIds?.length ? listBankTransferWindow(settings,ownerId,transferPivotIds) : Promise.resolve(undefined),
  ]);
  const base=saved[0]?.state ?? emptyAccountingState(ownerId);
  if (base.ownerId!==ownerId) throw new AccountingError("Financial state belongs to another owner.","ownership");
  const transferProviders=transferPivotIds?.length && includeImportedProviderFacts && ready[0]?.receipts_ready ? await loadImportedTransferProviders(settings,ownerId,base.accounts,{summaryReady:ready[0]?.provider_summaries_ready===true}) : undefined;
  const versionAfter=availability==="ready" ? await sourceVersion(settings,ownerId) : null;
  if (versionBefore!==versionAfter) throw new AccountingError("Source records changed while loading. Refresh and try again.","stale");
  const fresh=[...sourceMovements(ownerId,raw,messages),...imported.map((row) => row.movement)];
  // Bind explicit account identities before hydration so authoritative balance snapshots
  // are generated normally. Reapply categories after hydration so manual overrides win.
  const bound=applyAccountRules({...base,movements:fresh},rules.state);
  const hydrated=hydrateAccountingSources(base,bound.movements);
  return {state:applyAccountRules(hydrated,rules.state),availability,sourceVersion:versionAfter,rawTransactions:raw,bankMessages:messages,...(transferWindow ? {transferWindow} : {}),...(transferProviders ? {transferProviders} : {})};
}

export async function saveAccountingAction(settings:SupabaseSettings,ownerId:string,action:AccountingAction):Promise<AccountingResult> {
  const compact = (await query<{ready:boolean}>(settings,
    "select to_regprocedure('public.alfred_write_accounting_state_compact(uuid,bigint,text,text,text,jsonb)') is not null and to_regprocedure('public.alfred_compact_accounting_schema_20261105_v1()') is not null as ready"))[0]?.ready === true;
  // This is an uncached authoritative source read. A display generation is never a mutation base.
  const current=compact ? await loadAccounting(settings,ownerId,undefined,undefined,true,READ_MODEL_SQL) : await loadAccountingState(settings,ownerId);
  if (current.availability!=="ready") return current;
  // A durable event log, beyond the bounded in-memory undo history, enforces permanent request IDs.
  const prior=await query<{action_fingerprint:string}>(settings,"select action_fingerprint from public.accounting_events where owner_id=$1::uuid and request_id=$2",[ownerId,action.requestId]);
  const fingerprint=actionFingerprint(action);
  if (prior[0]) {
    if (prior[0].action_fingerprint!==fingerprint) throw new AccountingError("This request ID was used for a different action.","conflict");
    return current;
  }
  if (action.type === "undo" && action.expectedRevision === current.state.revision) {
    const { accountingUndoTarget } = await import("./reducer");
    const target = accountingUndoTarget(current.state), index = current.state.audit.indexOf(target);
    const { before: _omitted, ...metadata } = target;
    void _omitted;
    // Undo copies live in public.accounting_undo once that migration is in; before
    // it, they are still inside the saved record. An empty copy is never restored.
    const apart = (await query<{ready:boolean}>(settings,"select to_regclass('public.accounting_undo') is not null as ready"))[0]?.ready === true;
    const [history] = await query<{before:import("./types").AccountingData|null}>(settings,
      apart
        ? `select coalesce(u.before, nullif(s.state#>array['audit',$3::text,'before'], ${OMITTED_BEFORE_SQL})) as before from public.accounting_states s
           left join public.accounting_undo u on u.owner_id=s.owner_id and u.revision=(s.state#>>array['audit',$3::text,'revision'])::bigint
           where s.owner_id=$1::uuid and s.revision=$2::bigint and ((s.state#>array['audit',$3::text]) - 'before')=$4::jsonb`
        : `select nullif(state#>array['audit',$3::text,'before'], ${OMITTED_BEFORE_SQL}) as before from public.accounting_states
           where owner_id=$1::uuid and revision=$2::bigint and ((state#>array['audit',$3::text]) - 'before')=$4::jsonb`,
      [ownerId,current.state.revision,index,JSON.stringify(metadata)]);
    const before = history?.before;
    if (!before) throw new AccountingError("Financial records changed while loading Undo history. Refresh before saving.","stale");
    current.state = {...current.state,audit:current.state.audit.map((entry,position) => position === index ? {...entry,before} : entry)};
  }
  const next=applyAccountingAction(current.state,action);
  const rows=await query<{result:{status:"saved"|"duplicate"|"stale"|"conflict"|"source_changed";state?:AccountingState}}>(settings,
    compact ? "select public.alfred_write_accounting_state_compact($1::uuid,$2::bigint,$3,$4,$5,$6::jsonb) as result" : "select public.alfred_write_accounting_state($1::uuid,$2::bigint,$3,$4,$5,$6::jsonb) as result",
    [ownerId,action.expectedRevision,action.requestId,fingerprint,current.sourceVersion,JSON.stringify(next)]);
  const result=rows[0]?.result;
  if (result?.status==="conflict") throw new AccountingError("This request ID was used for a different action.","conflict");
  if (result?.status==="stale" || result?.status==="source_changed") throw new AccountingError("Financial records or source evidence changed. Refresh before saving.","stale");
  if (!result?.state) throw new AccountingError("The database did not confirm the financial change.","conflict");
  return {state:result.state,availability:"ready",sourceVersion:current.sourceVersion,rawTransactions:current.rawTransactions,bankMessages:current.bankMessages};
}
