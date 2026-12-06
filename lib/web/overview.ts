import { createHash } from "node:crypto";
import { budgetStarts } from "@/lib/finance/budgets";
import { z } from "zod";
import type { StudioSettings, UserProfile } from "@/lib/config";
import { inRows, presetRange, toLedgerRows, type LedgerRow } from "@/lib/finance/analytics";
import { withLedgerReceipts } from "@/lib/finance/accounting/receipts";
import { loadAccountingReadModel, type AccountingResult } from "@/lib/finance/accounting/persisted-store";
import { projectAccountingTransactions } from "@/lib/finance/accounting/view";
import { transferRows } from "@/lib/finance/accounting/transfer-rows";
import { zonedYmd } from "@/lib/finance/dates";
import { loadLedgerSnapshot } from "./ledger";
import { readDurableTracked } from "./durable-tracked";
import { chosenTracked, trackedCards } from "@/lib/finance/budget-offer";
import { createSupabaseTrackedStore } from "@/lib/finance/tracked-store";
import { buildOverviewSummary } from "./overview-summary";
import { ACTIVITY_SHOWS } from "./activity-handoff";
import { filterOverviewTransactions, OVERVIEW_PAGE_SIZE, paymentLabel, overviewTransactionQueryKey, type OverviewTransactionPage, type OverviewTransactionQuery } from "./overview-transactions";
import { durableDisplayEnabled, DurableDisplayUpdating, type DurableBundle } from "@/lib/finance/accounting/durable-read";
import { readDurableOverview, readDurableOverviewPage, overviewSummaryFromFacts, type DurableOverviewFacts } from "./durable-overview";
import { loadDurablePlanning, durablePlanningLedger } from "./durable-planning";
import { readDurableInsightFacts } from "./durable-insight-query";
import { getGettingStartedState } from "@/app/components/getting-started-state";
import { createSupabasePinStore } from "@/lib/finance/pins";
import { logError } from "@/lib/log";

const querySchema = z.strictObject({
  preset: z.enum(["this_month", "last_month", "last_3_months", "last_6_months", "this_year", "all"]),
  category: z.string().trim().min(1).max(40).nullable(),
  filters: z.strictObject({ search: z.string().max(200), type: z.enum(ACTIVITY_SHOWS), category: z.string().min(1).max(40), sort: z.enum(["date-desc", "date-asc", "amount-desc", "amount-asc"]) }),
  categories: z.array(z.string().trim().min(1).max(40)).max(40).optional(),
  paid: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
});
const listParam = (value: string | null) => value === null ? undefined : JSON.parse(value) as unknown;
const cursorSchema = z.strictObject({ offset: z.number().int().min(0).max(100_000_000), version: z.string().regex(/^[a-f0-9]{64}$/), queryHash: z.string().regex(/^[a-f0-9]{64}$/) });
export class InvalidOverviewPage extends Error {
  constructor() { super("That transaction page could not be read. Refresh Overview and try again."); }
}
export class OverviewChanged extends Error {
  constructor() { super("Your financial records changed. Refresh Overview before loading more transactions."); }
}
function parsedCursor(cursor: string | null) {
  if (!cursor) return null;
  try {
    if (cursor.length > 1200 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error("Invalid cursor");
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
  } catch { throw new InvalidOverviewPage(); }
}
export function parseOverviewTransactionQuery(params: URLSearchParams): OverviewTransactionQuery {
  const allowed = new Set(["range", "category", "tx_q", "tx_type", "tx_category", "tx_sort", "tx_cats", "tx_paid", "cursor"]);
  for (const key of params.keys()) if (!allowed.has(key) || params.getAll(key).length !== 1) throw new Error("Check the transaction filters.");
  return querySchema.parse({ preset: params.get("range") ?? "this_month", category: params.get("category"), filters: { search: params.get("tx_q") ?? "", type: params.get("tx_type") ?? "all", category: params.get("tx_category") ?? "all", sort: params.get("tx_sort") ?? "date-desc" }, categories: listParam(params.get("tx_cats")), paid: listParam(params.get("tx_paid")) });
}
function reportVersion(profile: UserProfile, accounting: AccountingResult, rows: LedgerRow[], today: string): string {
  // The legacy path has no durable source version, so fingerprint its actual read.
  return createHash("sha256").update(JSON.stringify([profile.profileId, profile.currency, today, accounting.state.revision, accounting.sourceVersion ?? rows])).digest("hex");
}
export function overviewTransactionPage(profile: UserProfile, accounting: AccountingResult, rows: LedgerRow[], today: string, input: OverviewTransactionQuery, cursor: string | null = null): OverviewTransactionPage {
  const query = querySchema.parse(input), queryKey = overviewTransactionQueryKey(query), version = reportVersion(profile, accounting, rows, today);
  const queryHash = createHash("sha256").update(queryKey).digest("hex");
  let offset = 0;
  const value=parsedCursor(cursor);
  if (value) {
    if (value.version !== version || value.queryHash !== queryHash) throw new OverviewChanged();
    offset = value.offset;
  }
  const range = presetRange(query.preset, today, rows.filter(row => row.currency === profile.currency));
  // Keep the established expense/income stable tie ordering of the Overview table. Transfers between
  // the person's own accounts are listed too, but are never part of `rows`, so no total takes them.
  const money = [...inRows(rows, range, profile.currency, "expense"), ...inRows(rows, range, profile.currency, "income")];
  const candidates = [...money, ...inRows(transferRows(accounting.bankMessages, accounting.state), range, profile.currency)];
  const filtered = filterOverviewTransactions(candidates, { ...query.filters, category: query.category ?? query.filters.category }, query);
  if (offset > filtered.length) throw new OverviewChanged();
  const page = filtered.slice(offset, offset + OVERVIEW_PAGE_SIZE);
  const receipts = new Map(withLedgerReceipts(page.filter(row => row.type !== "transfer"), accounting.state, profile.profileId).map(row => [row.id, row]));
  return {
    rows: page.map(row => row.type === "transfer" ? row : receipts.get(row.id)!), total: filtered.length, version, queryKey,
    categories: [...new Set(money.map(row => row.category))].sort(),
    methods: [...new Set(money.map(paymentLabel))].sort(),
    nextCursor: offset + page.length < filtered.length ? Buffer.from(JSON.stringify({ offset: offset + page.length, version, queryHash })).toString("base64url") : null,
  };
}

export function durableOverviewPage(profile:UserProfile,today:string,input:OverviewTransactionQuery,bundle:DurableBundle<DurableOverviewFacts['page']>,cursor:string|null=null):OverviewTransactionPage {
 const query=querySchema.parse(input),queryKey=overviewTransactionQueryKey(query),queryHash=createHash('sha256').update(queryKey).digest('hex');
 const version=createHash('sha256').update(JSON.stringify([profile.profileId,profile.currency,today,bundle.manifest.revision,bundle.manifest.sourceVersion,'durable',bundle.manifest.projectorVersion,bundle.token])).digest('hex');
 const selected=parsedCursor(cursor),offset=selected?.offset??0;
 if(selected&&(selected.version!==version||selected.queryHash!==queryHash))throw new OverviewChanged();
 const page=bundle.data;
 if(!Array.isArray(page.rows)||page.rows.length>15||!Number.isSafeInteger(page.total)||page.total<page.rows.length||!Array.isArray(page.categories)||(page.methods!==undefined&&!Array.isArray(page.methods)))throw new Error('The transaction display could not be verified.');
 if(offset>page.total)throw new OverviewChanged();
 return {...page,version,queryKey,categories:page.categories.map((item:unknown)=>typeof item==='string'?item:String((item as {category?:unknown}).category??'')).filter(Boolean).sort(),...(page.methods?{methods:[...page.methods].sort()}:{}),nextCursor:offset+page.rows.length<page.total?Buffer.from(JSON.stringify({offset:offset+page.rows.length,version,queryHash})).toString('base64url'):null};
}

export async function loadOverview(profile: UserProfile, settings: StudioSettings, query: OverviewTransactionQuery) {
  query=querySchema.parse(query);
  if(durableDisplayEnabled()){
    const today=zonedYmd(new Date(),profile.timezone);
    const [bundle,resources,pins]=await Promise.all([readDurableOverview(settings.supabase,profile,today,query),loadDurablePlanning(profile,settings),createSupabasePinStore(settings.supabase).list(profile.profileId).catch((error:unknown)=>(logError('pins_list',error),[]))]);
    if(bundle){
      const facts=await readDurableInsightFacts(settings.supabase,profile,today,resources.bills,resources.held.map(row=>`bank:${row.id}`),budgetStarts(resources.budgets,profile.timezone));
      if(!facts||facts.token!==bundle.token)throw new DurableDisplayUpdating();
      const ledger=durablePlanningLedger(profile,today,bundle.manifest,resources,facts.data);
      if(pins.length){
        const { readDurablePinnedCharts }=await import('./durable-pinned-charts');
        const pinned=await readDurablePinnedCharts(settings.supabase,profile,today,pins);
        if(!pinned||pinned.token!==bundle.token)throw new DurableDisplayUpdating();
        ledger.pinned=pinned.data;
      }
      const tracked=chosenTracked(await createSupabaseTrackedStore(settings.supabase).list(profile.profileId).catch((error:unknown)=>(logError('tracked_list',error),[])));
      if(tracked.length){
        const read=await readDurableTracked(settings.supabase,profile,today,tracked.map(item=>item.category));
        if(!read||read.token!==bundle.token)throw new DurableDisplayUpdating();
        const limited=new Set(ledger.budgets.filter(budget=>budget.period===today.slice(0,7)&&budget.currency===profile.currency).map(budget=>budget.category));
        ledger.tracked=trackedCards({tracked,rows:read.data.rows,limited,currency:profile.currency,today,firstDate:read.data.first});
      }else ledger.tracked=[];
      const setup=getGettingStartedState(ledger,{hasTransaction:bundle.manifest.ledger.count>0});
      return {ledger,summary:overviewSummaryFromFacts(bundle,today,profile.currency,setup),firstPage:durableOverviewPage(profile,today,query,{...bundle,data:bundle.data.page})};
    }
  }
  const { ledger, accounting } = await loadLedgerSnapshot(profile, settings, { receipts: false });
  const summary = buildOverviewSummary(ledger), firstPage = overviewTransactionPage(profile, accounting, ledger.rows, ledger.today, query);
  // Complete rows stay on the server. Detail rows cross the boundary once in firstPage.
  return { ledger: { ...ledger, rows: [] }, summary, firstPage };
}

/** Full source-coherent accounting precedes filtering/pagination; never page raw inputs or mutate state. */
export async function loadOverviewTransactionPage(profile: UserProfile, settings: StudioSettings, query: OverviewTransactionQuery, cursor: string | null) {
  query=querySchema.parse(query);
  const today=zonedYmd(new Date(),profile.timezone),offset=parsedCursor(cursor)?.offset??0;
  const bundle=await readDurableOverviewPage(settings.supabase,profile,today,query,offset);
  if(bundle)return durableOverviewPage(profile,today,query,bundle,cursor);
  const accounting = await loadAccountingReadModel(settings.supabase, profile.profileId);
  const transactions = accounting.availability === "ready" ? projectAccountingTransactions(accounting.rawTransactions, accounting.state) : accounting.rawTransactions;
  return overviewTransactionPage(profile, accounting, toLedgerRows(transactions), today, query, cursor);
}
