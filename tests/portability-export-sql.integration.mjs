/** Synthetic export SQL verification against every real migration.
 * PGLITE_MODULE=/path/to/pglite/dist/index.js node --import tsx tests/portability-export-sql.integration.mjs
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { ALFRED_EXPORT_SNAPSHOT_SQL, ALFRED_EXPORT_WITH_CATEGORIES_SNAPSHOT_SQL } from '../lib/portability/export.ts';
import { planNativeRestoration } from '../lib/portability/native-restoration.ts';
import { moneyNativeSupplement } from '../lib/portability/money-native.ts';
import { matchAccountRule, applyAccountRules } from '../lib/account-rules/matcher.ts';
import { CURRENT_FEATURE_IDS_SQL, PENDING_RECEIPT_SELECT_SQL } from '../lib/portability/pending.ts';
import { createArchive, readArchive } from '../portability/archive.mjs';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const owner='00000000-0000-4000-8000-000000000001';
const stranger='00000000-0000-4000-8000-000000000002';
let assertions=0;
const check=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);assertions++;};
const rows=async(sql,values=[]) => (await db.query(sql,values)).rows;
const fixtureArchive=async(sourceApp,namespace,exportedAt,datasets)=>readArchive(await createArchive({sourceApp,namespace,exportedAt,timezone:'Africa/Accra',currency:'GHS',coverage:[],datasets:{accounts:[],movements:[],snapshots:[],transfers:[],settlements:[],...datasets}}));
try {
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());`);
  const migrationDir=new URL('../supabase/migrations/',import.meta.url);
  const migrations=(await readdir(migrationDir)).filter(name=>name.endsWith('.sql')).sort();
  for(const name of migrations) {
    try { await db.exec(await readFile(new URL(name,migrationDir),'utf8')); }
    catch(error) { throw new Error(`Synthetic migration ${name} failed: ${error.message}`,{cause:error}); }
  }
  check(migrations.includes('20261102180000_data_portability.sql'),true,'draft portability schema loaded with actual historical migrations');
  await rows('insert into auth.users(id,raw_user_meta_data) values($1::uuid,$3::jsonb),($2::uuid,$4::jsonb)',[owner,stranger,JSON.stringify({preferred_name:'Synthetic owner'}),JSON.stringify({preferred_name:'Foreign owner'})]);
  await rows(`insert into public.transactions(transaction_id,created_at,transaction_date,user_id,owner_id,type,amount,currency,category,description,status,updated_at,source_update_id) values
    ('10000000-0000-4000-8000-000000000001',now(),'2026-11-01',$1::text,$1::text::uuid,'expense',123.45,'GHS','Groceries','Synthetic active','active',now(),'fixture:1'),
    ('10000000-0000-4000-8000-000000000002',now(),'2026-11-02',$1::text,$1::text::uuid,'expense',-20.00,'GHS','Groceries','Synthetic deleted refund','deleted',now(),'fixture:2'),
    ('10000000-0000-4000-8000-000000000003',now(),'2026-11-02',$2::text,$2::text::uuid,'income',999.99,'GHS','Income','Foreign owner transaction','active',now(),'fixture:3'),
    ('10000000-0000-4000-8000-000000000004',now(),'2026-11-02','legacy',null,'income',55.00,'GHS','Income','Unattributed legacy transaction','active',now(),'fixture:4')`,[owner,stranger]);
  await rows(`insert into public.budgets(budget_id,user_id,owner_id,period,category,amount,currency,created_at,updated_at) values('synthetic-budget',$1::text,$1::text::uuid,'2026-11','Groceries',1000,'GHS',now(),now())`,[owner]);
  await rows(`insert into public.savings_goals(goal_id,user_id,owner_id,name,target_amount,current_amount,currency,target_date,status,created_at,updated_at) values('synthetic-goal',$1::text,$1::text::uuid,'Synthetic deleted goal',1000,100,'GHS','2027-01-01','deleted',now(),now())`,[owner]);
  await rows(`insert into public.bank_messages(id,owner_id,source,channel,text_hash,direction,kind,amount,fee,currency,balance,occurred_at,status,raw) values('20000000-0000-4000-8000-000000000001',$1::uuid,'momo','manual','synthetic-hash','out','payment',123.45,1.23,'GHS',456.78,now(),'recorded','Synthetic bank evidence')`,[owner]);
  await rows(`insert into public.bills(owner_id,name,next_date,amount,currency,cadence,active) values($1::uuid,'Synthetic bill','2026-12-01',100.10,'GHS','monthly',false)`,[owner]);
  await rows(`insert into public.investments(id,owner_id,name,kind,provider,currency,invested_before,status) values('30000000-0000-4000-8000-000000000001',$1::uuid,'Synthetic investment','us_stocks','Fixture broker','USD',100.00,'closed')`,[owner]);
  await rows(`insert into public.investment_holdings(owner_id,investment_id,symbol,quantity,cost) values($1::uuid,'30000000-0000-4000-8000-000000000001','SYN',1.123456,10.50)`,[owner]);
  await rows(`insert into public.investment_values(owner_id,investment_id,value,as_of,source) values($1::uuid,'30000000-0000-4000-8000-000000000001',99.10,now(),'reported')`,[owner]);
  await rows(`insert into public.investment_contributions(owner_id,investment_id,amount,currency,occurred_on,note) values($1::uuid,'30000000-0000-4000-8000-000000000001',-5.55,'USD','2026-11-02','Synthetic withdrawal')`,[owner]);
  await rows(`insert into public.people(owner_id,person_key,name,note) values($1::uuid,'synthetic-person','Synthetic Person','Fixture note')`,[owner]);
  await rows(`insert into public.payee_rules(owner_id,payee_key,category,description,kind) values($1::uuid,'synthetic-payee','Groceries','Fixture payee','category')`,[owner]);
  await rows(`insert into public.about_me(owner_id,note,account) values($1::uuid,'Synthetic excluded managed account','1234')`,[owner]);
  await rows(`insert into public.loans(owner_id,person,person_key,kind,amount,currency,occurred_at,note) values($1::uuid,'Synthetic Person','synthetic-person','borrowed',12.34,'GHS',now(),'Synthetic debt')`,[owner]);
  await rows(`insert into public.label_undo(owner_id,changes) values($1::uuid,'[]'::jsonb)`,[owner]);
  await rows(`insert into public.messages(conversation_id,owner_id,channel,role,body,meta) select id,$1::uuid,'web','user','Synthetic finance note','{"fixture":true}'::jsonb from public.conversations where owner_id=$1::uuid`,[owner]);
  await rows(`insert into public.ingest_tokens(owner_id,token_hash) values($1::uuid,'SYNTHETIC_SECRET_SHOULD_NOT_EXPORT')`,[owner]);
  await rows(`update public.telegram_accounts set telegram_user_id=987654321,chat_id=987654321 where owner_id=$1::uuid`,[owner]);
  const historicalState={ownerId:owner,revision:0,accounts:[],movements:[],snapshots:[],transfers:[],settlements:[],audit:[]};
  const retainedArchive=await fixtureArchive('money-tracker','synthetic:retained-money','2026-11-02T12:00:00.000Z',{'moneyTracker.native':{thirdPartyGroups:[{id:'synthetic-preserved-group',note:'Unsupported preserved fixture'}]}});
  await rows(`insert into public.finance_import_receipts(owner_id,id,archive_id,archive,summary,before_state,after_state,source_version_after) values($1::uuid,'synthetic-history',$2,$3::jsonb,'{}'::jsonb,$4::jsonb,$4::jsonb,'synthetic-version')`,[owner,retainedArchive.archiveId,JSON.stringify(retainedArchive),JSON.stringify(historicalState)]);
  await rows(`insert into public.imported_finance_sources(owner_id,movement_id,receipt_id,movement) values($1::uuid,'synthetic-imported','synthetic-history',$2::jsonb)`,[owner,JSON.stringify({id:'synthetic-imported',ownerId:owner,amountMinor:1000,taxMinor:10})]);
  await rows(`insert into public.finance_import_native_origins(owner_id,table_name,record_key,namespace,source_key,receipt_id) values($1::uuid,'budgets','synthetic-budget','synthetic:canonical-source','original-budget','synthetic-history'),($1::uuid,'investments','30000000-0000-4000-8000-000000000001','synthetic:canonical-source','original-investment','synthetic-history')`,[owner]);
  const result=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[owner]))[0].native;
  await rows(`insert into public.custom_categories(owner_id,category_id,name,type,created_at) values
    ($1::uuid,'synthetic-shopping','Shopping','expense','2026-11-05T12:00:00Z'),
    ($1::uuid,'synthetic-side-projects','Side projects','income','2026-11-05T12:01:00Z'),
    ($2::uuid,'foreign-private-category','Foreign private category','expense','2026-11-05T12:02:00Z')`,[owner,stranger]);
  const withCategories=(await rows(ALFRED_EXPORT_WITH_CATEGORIES_SNAPSHOT_SQL,[owner]))[0].native;
  check(withCategories.tables.customCategories.map(({category_id,name,type})=>({category_id,name,type})),[
    {category_id:'synthetic-shopping',name:'Shopping',type:'expense'},
    {category_id:'synthetic-side-projects',name:'Side projects',type:'income'},
  ],'optional snapshot preserves exact owner-scoped category names and types');
  check(withCategories.tables.customCategories.every(row=>typeof row.id==='string'),true,'category identity integers export as exact text');
  check(withCategories.tables.customCategories[0].created_at,'2026-11-05T12:00:00+00:00','category creation timestamp preserved');
  check(JSON.stringify(withCategories).includes('Foreign private category'),false,'optional category snapshot excludes other owner definitions');
  const {customCategories,...withoutCategories}=withCategories.tables;
  check(withoutCategories,result.tables,'optional categories remain part of the same complete native snapshot');
  check(Object.hasOwn(result.tables,'customCategories'),false,'baseline query retains no dependency on optional category storage');
  const categoryOnly={schema:1,tables:{customCategories},settings:withCategories.settings};
  const preservedCategories=planNativeRestoration(result,[{namespace:'synthetic:category-source',native:categoryOnly}],'synthetic:category-destination',new Date().toISOString());
  check(Object.values(preservedCategories.summary.additions).reduce((sum,n)=>sum+n,0),0,'category definitions do not create unreviewed restore actions');
  check(preservedCategories.summary.coverage.find(row=>row.dataset==='alfred.native.customCategories')?.status,'preserved','import preview labels category definitions as preserved evidence');
  check(preservedCategories.summary.coverage.find(row=>row.dataset==='alfred.native.customCategories')?.reason.includes('recreate these categories manually'),true,'import preview explains manual category recreation');
  check(result.schema,1,'real snapshot query executes against actual tables and columns');
  check(Object.keys(result.tables).length,22,'every declared native domain is present');
  check(result.tables.transactions.length,2,'owner filter retains active and deleted owned rows only');
  check(result.tables.transactions.map(row=>row.amount),['123.45','-20.00'],'numeric strings retain exact values and signs');
  check(result.tables.savingsGoals[0].status,'deleted','deleted goal evidence retained');
  check(result.tables.bills[0].active,false,'inactive bills retained');
  check(result.tables.investments[0].status,'closed','closed investments retained');
  check(result.tables.investmentHoldings[0].quantity,'1.123456','fractional quantities exact');
  check(result.tables.investmentValues[0].value,'99.10','reported investment value exact');
  check(result.tables.investmentContributions[0].amount,'-5.55','withdrawal sign retained');
  check(result.tables.bankMessages[0].fee,'1.23','bank fee exact');
  check(result.tables.bankMessages[0].balance,'456.78','reported balance exact');
  check(result.tables.loans[0].kind,'borrowed','borrowing retained');
  check(result.tables.aboutMe[0].account,'1234','managed-account note retained');
  check(result.tables.messages[0].body,'Synthetic finance note','conversation note retained');
  check(result.settings.profile.preferred_name,'Synthetic owner','authenticated profile selected');
  check(result.settings.reminderPreferences.morning_enabled,false,'reminder settings present');
  check(JSON.stringify(result).includes('Foreign owner transaction'),false,'other owner excluded');
  check(JSON.stringify(result).includes('Unattributed legacy transaction'),false,'legacy ownership never guessed');
  check(JSON.stringify(result).includes('SYNTHETIC_SECRET_SHOULD_NOT_EXPORT'),false,'credentials excluded');
  check(JSON.stringify(result).includes('987654321'),false,'Telegram connection binding excluded');
  check(JSON.stringify(result).includes('owner_id'),false,'outer projections exclude ownership IDs');
  check(result.retainedArchives.length,1,'import history remains exportable');
  check(result.retainedArchives[0].archive.datasets['moneyTracker.native'].thirdPartyGroups[0].note,'Unsupported preserved fixture','unsupported retained archive records are never dropped');
  check(result.tables.importReceipts[0].archive_id,retainedArchive.archiveId,'import receipt provenance retained');
  check(result.tables.importedSources[0].movement.taxMinor,10,'durable imported tax evidence included');
  check(result.tables.budgets[0].importProvenance,{namespace:'synthetic:canonical-source',sourceId:'original-budget'},'native budget preserves original cross-hop identity');
  check(result.tables.investments[0].importProvenance,{namespace:'synthetic:canonical-source',sourceId:'original-investment'},'native investment preserves original cross-hop identity');
  check(result.tables.investments[0].import_notifications_paused,false,'native notification pause setting exported');
  // Execute the actual TypeScript native planner and its actual SQL commit, then re-export.
  const destination='00000000-0000-4000-8000-000000000003';
  await rows('insert into auth.users(id) values($1::uuid)',[destination]);
  const destinationBefore=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[destination]))[0].native;
  const planned=planNativeRestoration(destinationBefore,[{namespace:'synthetic:export-source',native:result}],'synthetic:destination',new Date().toISOString());
  check(planned.summary.conflicts,[],'actual planner accepts actual PostgreSQL exported native values');
  check(planned.summary.additions.about_me,0,'source collection filtering note stays archive-only');
  check(Object.values(planned.summary.additions).reduce((sum,n)=>sum+n,0),11,'actual planner stages all applicable native feature records');
  const importId='synthetic-actual-planner';
  const importArchive=await fixtureArchive('alfred','synthetic:export-source','2026-11-02T12:00:00.000Z',{'alfred.native':result});
  const importArchiveId=importArchive.archiveId;
  const before={ownerId:destination,revision:0,accounts:[],movements:[],snapshots:[],transfers:[],settlements:[],audit:[]};
  const after={...before,revision:1,audit:[{id:`import:${importId}`,requestId:`import:${importId}`,action:'import',actionFingerprint:importArchiveId,at:'2026-11-02T12:00:00.000Z',revision:1,before:{accounts:[],movements:[],snapshots:[],transfers:[],settlements:[]}}]};
  const versions=(await rows('select public.alfred_accounting_source_version($1::uuid) as source,public.alfred_portability_native_version($1::uuid) as native',[destination]))[0];
  await rows(`insert into public.finance_import_previews(owner_id,id,archive_id,source_version,native_version,native_plan,expected_revision,base_hash,before_state,next_state,sources,archive,summary,expires_at) values($1::uuid,$2,$3,$4,$5,$6::jsonb,0,'synthetic',$7::jsonb,$8::jsonb,'[]'::jsonb,$9::jsonb,$10::jsonb,now()+interval '20 minutes')`,[destination,importId,importArchiveId,versions.source,versions.native,JSON.stringify(planned.plan),JSON.stringify(before),JSON.stringify(after),JSON.stringify(importArchive),JSON.stringify({canConfirm:true,counts:{accounts:0,movements:0,snapshots:0,transfers:0,settlements:0},unsupported:[]})]);
  const committed=(await rows('select public.alfred_confirm_finance_import($1::uuid,$2) as result',[destination,importId]))[0].result;
  check(committed.status,'saved','actual planner native plan commits through actual atomic SQL RPC');
  const reexported=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[destination]))[0].native;
  check(reexported.tables.investmentHoldings[0].quantity,'1.123456','planner/SQL/export retain fractional holding precision');
  check(reexported.tables.investmentContributions[0].amount,'-5.55','planner/SQL/export retain withdrawal sign');
  check(reexported.tables.investments[0].import_notifications_paused,true,'planner/SQL enforce paused investment notifications');
  check(reexported.tables.bills[0].active,false,'planner/SQL enforce paused bills');
  check(reexported.tables.messages[0].body,'Synthetic finance note','planner/SQL populate destination historical conversation');
  check(reexported.tables.transactions,[],'native restore does not replay duplicate raw cash transactions');
  check(reexported.tables.bankMessages,[],'native restore does not activate raw bank evidence');
  check(reexported.tables.loans[0].bank_message_id,null,'native loans do not activate foreign raw bank links');
  const repeat=planNativeRestoration(reexported,[{namespace:'synthetic:export-source',native:result}],'synthetic:destination',new Date().toISOString());
  check(repeat.summary.conflicts,[],'repeat actual SQL export values normalize without spurious conflicts');
  check(repeat.summary.duplicates,11,'all applicable native records are exact duplicates on repeat');
  check(Object.values(repeat.summary.additions).reduce((sum,n)=>sum+n,0),0,'repeat planner makes no additional native writes');
  const returned=planNativeRestoration(reexported,[{namespace:'synthetic:other-host',native:reexported}],'synthetic:destination',new Date().toISOString());
  check(returned.summary.conflicts,[],'provenance survives a native export/import hop');
  check(returned.summary.duplicates,11,'cross-hop provenance retains canonical native identities');

  // Money Tracker's deterministic native supplement feeds the same planner and transaction.
  const moneyDestination='00000000-0000-4000-8000-000000000004';
  await rows('insert into auth.users(id) values($1::uuid)',[moneyDestination]);
  await rows(`insert into public.about_me(id,owner_id,note,account) values('80000000-0000-4000-8000-000000000001',$1::uuid,'Synthetic pre-existing destination note',null)`,[moneyDestination]);
  const moneyBefore=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[moneyDestination]))[0].native;
  const moneyAt='2026-11-02T12:00:00.000Z';
  const moneyArchive=await fixtureArchive('money-tracker','synthetic:money-source',moneyAt,{
    'moneyTracker.native':{planning:{plans:{'2026-11':{month:'2026-11',categoryLimits:{Groceries:12500},repeat:false},'2026-12':{mode:'income-plan',expectedIncome:200000,keepAside:10000,investmentTarget:5000,focus:'Synthetic income plan',repeat:false}},overrides:{payment:{note:'Synthetic exact payment note',purpose:'Synthetic purpose'}},rules:[{id:'synthetic-rule',account:'bank:synthetic',description:'Synthetic merchant',category:'Groceries',active:true}],thirdPartyGroups:[{id:'synthetic-preserved-only'}]},bills:{bills:[{id:'synthetic-rent',name:'Synthetic Money rent',nextDate:'2026-12-01',amount:120000,cadence:'monthly',active:true,confirmedAt:moneyAt}]}},
    'moneyTracker.portfolios':{portfolios:[{id:'synthetic-us',name:'Synthetic Money portfolio',currency:'USD',market:'US stocks',reportedValue:125000,marketAsOf:'2026-11-01',holdings:[{symbol:'SYN',quantity:'2.5',costBasis:10000}]}]},
  });
  const supplemented=moneyNativeSupplement(moneyArchive);
  check(supplemented!==null,true,'Money native supplement recognizes synthetic Money archive');
  const moneyPlanned=planNativeRestoration(moneyBefore,[supplemented],'synthetic:money-destination',moneyAt);
  check(moneyPlanned.summary.conflicts,[],'actual Money supplement passes actual native planner');
  check(moneyPlanned.summary.additions,{budgets:1,savings_goals:0,bills:1,investments:1,investment_holdings:1,investment_values:1,investment_contributions:0,loans:0,people:0,payee_rules:0,about_me:5,messages:0,account_rules:0,account_bindings:0},'exact Money native restoration counts');
  const moneyImportId='synthetic-actual-money-planner';
  const moneyEmpty={ownerId:moneyDestination,revision:0,accounts:[],movements:[],snapshots:[],transfers:[],settlements:[],audit:[]};
  const moneyAfter={...moneyEmpty,revision:1,audit:[{id:`import:${moneyImportId}`,requestId:`import:${moneyImportId}`,action:'import',actionFingerprint:moneyArchive.archiveId,at:moneyAt,revision:1,before:{accounts:[],movements:[],snapshots:[],transfers:[],settlements:[]}}]};
  const moneyVersions=(await rows('select public.alfred_accounting_source_version($1::uuid) as source,public.alfred_portability_native_version($1::uuid) as native',[moneyDestination]))[0];
  await rows(`insert into public.finance_import_previews(owner_id,id,archive_id,source_version,native_version,native_plan,expected_revision,base_hash,before_state,next_state,sources,archive,summary,expires_at) values($1::uuid,$2,$3,$4,$5,$6::jsonb,0,'synthetic',$7::jsonb,$8::jsonb,'[]'::jsonb,$9::jsonb,$10::jsonb,now()+interval '20 minutes')`,[moneyDestination,moneyImportId,moneyArchive.archiveId,moneyVersions.source,moneyVersions.native,JSON.stringify(moneyPlanned.plan),JSON.stringify(moneyEmpty),JSON.stringify(moneyAfter),JSON.stringify(moneyArchive),JSON.stringify({canConfirm:true,counts:{accounts:0,movements:0,snapshots:0,transfers:0,settlements:0},unsupported:['third-party allocation preserved']})]);
  const moneyCommitted=(await rows('select public.alfred_confirm_finance_import($1::uuid,$2) as result',[moneyDestination,moneyImportId]))[0].result;
  check(moneyCommitted.status,'saved','Money supplement commits through actual atomic SQL');
  check(moneyCommitted.receipt.investmentNotificationsPaused,true,'Money import receipt reports paused portfolio notifications');
  const moneyExported=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[moneyDestination]))[0].native;
  check(moneyExported.tables.budgets[0].amount,'125.00','Money category minor-unit limit becomes exact Alfred budget amount');
  check(moneyExported.tables.budgets[0].category,'Groceries','Money category is retained without inferred mapping');
  check(moneyExported.tables.bills[0].amount,'1200.00','Money bill amount preserved');
  check(moneyExported.tables.bills[0].active,false,'Money bills begin paused');
  check(moneyExported.tables.investments[0].import_notifications_paused,true,'Money portfolio alerts begin paused');
  check(moneyExported.tables.investments[0].import_cost_basis_unknown,true,'Money unknown portfolio basis survives planner, SQL and export');
  check(moneyExported.tables.investmentHoldings[0].quantity,'2.500000','Money explicitly known quantity populates native holding');
  check(moneyExported.tables.investmentHoldings[0].cost,'100.00','Money explicitly known position basis retained');
  check(moneyExported.tables.investmentValues[0].value,'1250.00','Money dated reported portfolio value populates native reported value');
  check(moneyExported.tables.investmentValues[0].as_of,'2026-11-01T00:00:00+00:00','Money stated portfolio value date retained');
  const moneyNotes=moneyExported.tables.aboutMe.map(row=>row.note).join('\n');
  check(moneyNotes.includes('expectedIncome'),true,'Money income plan populates exact Notebook evidence');
  check(moneyNotes.includes('Synthetic exact payment note'),true,'Money payment notes populate Notebook');
  check(moneyNotes.includes('Synthetic merchant'),true,'Money future rule preserved in Notebook');
  check(moneyExported.tables.payeeRules,[],'Money merchant rule is never broadened into an inferred payee rule');
  check(moneyExported.tables.savingsGoals,[],'Money income intention is never invented savings progress');
  check(moneyExported.tables.transactions,[],'Money native supplement does not double-insert raw cash ledger');
  check(moneyExported.tables.bankMessages,[],'Money native supplement does not activate future bank evidence');
  const moneyRepeated=planNativeRestoration(moneyExported,[supplemented],'synthetic:money-destination',moneyAt);
  check(moneyRepeated.summary.conflicts,[],'repeat Money native preview has no spurious conflicts');
  check(Object.values(moneyRepeated.summary.additions).reduce((sum,n)=>sum+n,0),0,'repeat Money native preview stages zero additional records');
  check(moneyRepeated.summary.duplicates,10,'repeat Money native preview recognizes all ten native records');
  const moneyUndo=(await rows('select public.alfred_undo_finance_import($1::uuid,$2) as result',[moneyDestination,moneyImportId]))[0].result;
  check(moneyUndo.status,'saved','Money native restoration has safe atomic undo');
  const moneyUndone=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[moneyDestination]))[0].native;
  check(moneyUndone.tables.accountingStates[0].state.movements,[],'Money undo leaves no activated core cash movements');
  check(moneyUndone.tables.accountingEvents.length,2,'Money undo retains import and undo audit evidence');
  for(const table of ['budgets','bills','investments','investmentHoldings','investmentValues']) check(moneyUndone.tables[table],[],`Money undo removes only imported ${table} records`);
  check(moneyUndone.tables.aboutMe.length,1,'Money undo preserves pre-existing destination Notebook record');
  check(moneyUndone.tables.aboutMe[0].note,'Synthetic pre-existing destination note','Money undo never overwrites earlier destination notes');
  check(moneyUndone.retainedArchives[0].archive.datasets['moneyTracker.native'].planning.thirdPartyGroups[0].id,'synthetic-preserved-only','Money undo retains unsupported original source archive');
  const unaffected=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[destination]))[0].native;
  check(unaffected.tables.investmentHoldings.length,1,'Money undo preserves other owner native holdings');
  check(unaffected.tables.aboutMe,[],'Money undo never applies source managed-account filter to another owner');

  // A previously stored core-only archive can be activated by a later deterministic adapter.
  const recoveryOwner='00000000-0000-4000-8000-000000000005';
  await rows('insert into auth.users(id) values($1::uuid)',[recoveryOwner]);
  const recoverySourceId='synthetic-stored-core-only';
  async function recoveryStage(id,nativePlan,{activationOf=null,activationKey=null}={}) {
    const base=(await rows('select state from public.accounting_states where owner_id=$1::uuid',[recoveryOwner]))[0]?.state??{ownerId:recoveryOwner,revision:0,accounts:[],movements:[],snapshots:[],transfers:[],settlements:[],audit:[]};
    const next={...base,revision:base.revision+1,audit:[...base.audit,{id:`import:${id}`,requestId:`import:${id}`,action:'import',actionFingerprint:moneyArchive.archiveId,at:moneyAt,revision:base.revision+1,before:{accounts:base.accounts,movements:base.movements,snapshots:base.snapshots,transfers:base.transfers,settlements:base.settlements}}]};
    await rows(`insert into public.finance_import_previews(owner_id,id,archive_id,activation_of,activation_key,source_version,native_version,native_plan,expected_revision,base_hash,before_state,next_state,sources,archive,summary,expires_at) values($1::uuid,$2,$3,$4,$5,public.alfred_accounting_source_version($1::uuid),public.alfred_portability_native_version($1::uuid),$6::jsonb,$7,'synthetic-recovery',$8::jsonb,$9::jsonb,'[]'::jsonb,$10::jsonb,'{"canConfirm":true,"counts":{},"unsupported":[]}'::jsonb,now()+interval '20 minutes')`,[recoveryOwner,id,moneyArchive.archiveId,activationOf,activationKey,JSON.stringify(nativePlan),base.revision,JSON.stringify(base),JSON.stringify(next),JSON.stringify(moneyArchive)]);
  }
  const recoveryConfirm=async(id)=>(await rows('select public.alfred_confirm_finance_import($1::uuid,$2) as result',[recoveryOwner,id]))[0].result;
  await recoveryStage(recoverySourceId,{});
  check((await recoveryConfirm(recoverySourceId)).status,'saved','older core-only importer stores unsupported Money native records');
  const sourceStored=(await rows('select archive,archive_id from public.finance_import_receipts where owner_id=$1::uuid and id=$2',[recoveryOwner,recoverySourceId]))[0];
  check(sourceStored.archive.datasets['moneyTracker.native'].planning.overrides.payment.note,'Synthetic exact payment note','pending stored records remain recoverable from original receipt');
  const emptyRecovery=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[recoveryOwner]))[0].native;
  const recoveryPlan=planNativeRestoration(emptyRecovery,[moneyNativeSupplement(sourceStored.archive)],'synthetic:recovery-destination',moneyAt);
  check(recoveryPlan.summary.conflicts,[],'new adapter replans stored source without reupload or AI');
  check(Object.values(recoveryPlan.summary.additions).reduce((sum,n)=>sum+n,0),10,'new adapter identifies ten newly supported native additions');
  const recoveryKey=createHash('sha256').update(JSON.stringify({sourceReceiptId:recoverySourceId,adapterVersion:'synthetic-native-v2',additions:recoveryPlan.plan})).digest('hex');
  const recoveryActivationId='synthetic-stored-activation';
  await recoveryStage(recoveryActivationId,recoveryPlan.plan,{activationOf:recoverySourceId,activationKey:recoveryKey});
  const recovered=await recoveryConfirm(recoveryActivationId);
  check(recovered.status,'saved','newly supported stored records commit through actual activation SQL');
  check(recovered.receipt.activationOf,recoverySourceId,'activation receipt links original stored source receipt');
  check(recovered.receipt.originalArchiveId,moneyArchive.archiveId,'activation retains actual original archive identity');
  check(recovered.receipt.archiveId,sourceStored.archive_id,'activation never invents a replacement archive ID');
  check(recovered.receipt.isActivation,true,'receipt identifies recoverable-record activation');
  const activationExport=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[recoveryOwner]))[0].native;
  check(activationExport.tables.budgets.length,1,'stored budget becomes visible after new adapter activation');
  check(activationExport.tables.aboutMe.length,5,'stored notes become visible after new adapter activation');
  check(activationExport.tables.investmentHoldings.length,1,'stored holding becomes visible after new adapter activation');
  check(activationExport.tables.investments[0].import_cost_basis_unknown,true,'stored unknown basis remains explicit during activation');
  await recoveryStage('synthetic-chained-activation',{}, {activationOf:recoveryActivationId,activationKey:'d'.repeat(64)});
  check((await recoveryConfirm('synthetic-chained-activation')).status,'conflict','recovery always links original source instead of chaining activation receipts');
  const activationEvents=activationExport.tables.accountingEvents.length;
  check((await recoveryConfirm(recoveryActivationId)).status,'duplicate','activation confirm retry is idempotent');
  await recoveryStage('synthetic-stored-activation-retry',recoveryPlan.plan,{activationOf:recoverySourceId,activationKey:recoveryKey});
  const duplicateRecovery=await recoveryConfirm('synthetic-stored-activation-retry');
  check(duplicateRecovery.status,'duplicate','same stable activation key returns existing activation receipt');
  check(duplicateRecovery.receipt.id,recoveryActivationId,'activation-key retry returns original activation generation');
  await recoveryStage('synthetic-stored-initial-retry',{});
  const initialRetry=await recoveryConfirm('synthetic-stored-initial-retry');
  check(initialRetry.receipt.id,recoverySourceId,'initial import barrier still returns source receipt after activation');
  check(initialRetry.receipt.isActivation,false,'initial import retry never returns a child activation receipt');
  check(initialRetry.receipt.undoAvailable,false,'source receipt cannot advertise undo while activation is active');
  check((await rows('select public.alfred_undo_finance_import($1::uuid,$2) as result',[recoveryOwner,recoverySourceId]))[0].result.status,'activation_active','source undo explicitly blocks active recovered feature effects');
  check((await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[recoveryOwner]))[0].native.tables.accountingEvents.length,activationEvents,'activation retries do not add accounting events');
  check((await rows('select public.alfred_undo_finance_import($1::uuid,$2) as result',[recoveryOwner,recoveryActivationId]))[0].result.status,'saved','activation has its own safe undo');
  const recoveryUndone=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[recoveryOwner]))[0].native;
  check(recoveryUndone.tables.aboutMe,[],'undo removes recovered native effects without deleting stored source');
  check(recoveryUndone.retainedArchives.length,2,'original archive and activation receipt retain complete source evidence');
  check((await recoveryConfirm(recoveryActivationId)).receipt.undoneAt!==null,true,'old activation retry stays undone without resurrection');

  // Account-specific Money rules enter the same durable rule store used by Alfred and its bot.
  const ruleOwner='00000000-0000-4000-8000-000000000006';
  await rows('insert into auth.users(id) values($1::uuid)',[ruleOwner]);
  const rulePreviewId='synthetic-money-account-rule-native';
  const mainSource='Synthetic Source Main',otherSource='Synthetic Source Other';
  const mainTarget='synthetic-destination-main-account',otherTarget='synthetic-destination-other-account';
  const anchoredDatasets=structuredClone(moneyArchive.datasets);
  anchoredDatasets.accounts=[mainSource,otherSource].map(id=>({id,label:id,provider:'Synthetic provider',currency:'GHS',includeInCash:true,createdAt:moneyAt}));
  anchoredDatasets['moneyTracker.native'].snapshot={accounts:[{account:mainSource},{account:otherSource}]};
  anchoredDatasets['moneyTracker.native'].planning.rules=[{id:'anchored-rule',account:mainSource,description:'  Shop   ABC  ',category:'Food',direction:'out',active:true,createdAt:'2026-11-01T00:00:00.000Z'}];
  const anchoredMoney=await fixtureArchive('money-tracker','synthetic:money-source',moneyAt,anchoredDatasets);
  const anchoredSource=moneyNativeSupplement(anchoredMoney);
  check(anchoredSource.native.accountRules.rules.length,1,'anchored Money rule receives exact source account mapping');
  check(anchoredSource.native.accountRules.bindings,[],'Money import never guesses a future SMS account binding');
  const ruleCurrent=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[ruleOwner]))[0].native;
  const ruleContext={ownerId:ruleOwner,previewId:rulePreviewId,accountIdMap:new Map([[mainSource,mainTarget],[otherSource,otherTarget]]),destinationNamespace:'synthetic:rule-destination'};
  const nativeRulesPlanned=planNativeRestoration(ruleCurrent,[anchoredSource],'synthetic:rule-destination',moneyAt,ruleContext);
  check(nativeRulesPlanned.summary.conflicts,[],'actual rule-aware native planner accepts anchored Money rule');
  check(nativeRulesPlanned.summary.additions.account_rules,1,'preview counts the real account-specific rule addition');
  check(nativeRulesPlanned.summary.additions.account_bindings,0,'preview has no inferred account binding addition');
  const ruleAccounts=[{id:mainTarget,label:'Synthetic Main',provider:'momo',currency:'GHS',includeInCash:true,createdAt:moneyAt},{id:otherTarget,label:'Synthetic Other',provider:'momo',currency:'GHS',includeInCash:true,createdAt:moneyAt}];
  const ruleBefore={ownerId:ruleOwner,revision:0,accounts:[],movements:[],snapshots:[],transfers:[],settlements:[],audit:[]};
  const ruleAfter={...ruleBefore,revision:1,accounts:ruleAccounts,audit:[{id:`import:${rulePreviewId}`,requestId:`import:${rulePreviewId}`,action:'import',actionFingerprint:anchoredMoney.archiveId,at:moneyAt,revision:1,before:{accounts:[],movements:[],snapshots:[],transfers:[],settlements:[]}}]};
  await rows(`insert into public.finance_import_previews(owner_id,id,archive_id,source_version,native_version,native_plan,expected_revision,base_hash,before_state,next_state,sources,archive,summary,expires_at) values($1::uuid,$2,$3,public.alfred_accounting_source_version($1::uuid),public.alfred_portability_native_version($1::uuid),$4::jsonb,0,'synthetic-rules',$5::jsonb,$6::jsonb,'[]'::jsonb,$7::jsonb,'{"canConfirm":true,"counts":{},"unsupported":[]}'::jsonb,now()+interval '20 minutes')`,[ruleOwner,rulePreviewId,anchoredMoney.archiveId,JSON.stringify(nativeRulesPlanned.plan),JSON.stringify(ruleBefore),JSON.stringify(ruleAfter),JSON.stringify(anchoredMoney)]);
  const ruleCommitted=(await rows('select public.alfred_confirm_finance_import($1::uuid,$2) as result',[ruleOwner,rulePreviewId]))[0].result;
  check(ruleCommitted.status,'saved','actual Money rule planner commits after its new accounts exist in the same transaction');
  const persistedRules=(await rows('select state from public.account_rule_states where owner_id=$1::uuid',[ruleOwner]))[0].state;
  check(persistedRules.rules[0].accountId,mainTarget,'durable imported rule uses exact destination account');
  check(persistedRules.rules[0].merchantExact,'shop abc','durable imported rule preserves exact normalized merchant descriptor');
  check(persistedRules.rules[0].direction,'out','durable imported rule preserves direction');
  check(persistedRules.rules[0].importProvenance.sourceId,'rule:anchored-rule','durable imported rule retains source identity');
  const syntheticMovement={id:'synthetic-rule-movement',ownerId:ruleOwner,accountId:mainTarget,direction:'out',status:'review',sourceStatus:'review',amountMinor:1000,feeMinor:50,taxMinor:10,currency:'GHS',date:'2026-11-02',occurredAt:moneyAt,description:' Shop ABC ',category:'Uncategorized',sourceCategory:'Uncategorized',sourceId:'synthetic-rule-evidence',sourceKind:'manual',sourceFingerprint:'f'.repeat(64),legacyTransactionId:null,feeTransactionId:null,legacyClassification:null};
  check(matchAccountRule(syntheticMovement,persistedRules).category,'Food','actual app/bot matcher applies imported rule on assigned account');
  check(matchAccountRule({...syntheticMovement,accountId:otherTarget},persistedRules).category,null,'same merchant on another account never matches imported rule');
  check(matchAccountRule({...syntheticMovement,description:'Shop ABC extended'},persistedRules).category,null,'merchant matching never broadens to substring or fuzzy rules');
  check(matchAccountRule({...syntheticMovement,direction:'in'},persistedRules).category,null,'incoming movement never matches outgoing source rule');
  check(matchAccountRule({...syntheticMovement,occurredAt:'2026-10-31T23:59:59.000Z'},persistedRules).category,null,'rule does not backdate before source effective time');
  const manuallyClassified=applyAccountRules({...ruleAfter,movements:[{...syntheticMovement,category:'Manual category',categoryOrigin:'manual'}]},persistedRules);
  check(manuallyClassified.movements[0].category,'Manual category','imported rule never replaces explicit manual category');
  check(applyAccountRules({...ruleAfter,movements:[syntheticMovement]},persistedRules).movements[0].status,'review','rule classification never confirms a review movement');
  const ruleExport=(await rows(ALFRED_EXPORT_SNAPSHOT_SQL,[ruleOwner]))[0].native;
  check(ruleExport.tables.accountRuleStates[0].state.rules[0].importProvenance.sourceId,'rule:anchored-rule','native export preserves rule provenance for future transfers');
  const ruleRepeated=planNativeRestoration(ruleExport,[anchoredSource],'synthetic:rule-destination',moneyAt,ruleContext);
  check(ruleRepeated.summary.conflicts,[],'repeat native rule preview has no conflicts');
  check(ruleRepeated.summary.duplicateCounts.account_rules,1,'repeat preview recognizes canonical rule duplicate');
  check(Object.values(ruleRepeated.summary.additions).reduce((sum,n)=>sum+n,0),0,'repeat Money rule preview stages zero additions');
  check((await rows('select public.alfred_undo_finance_import($1::uuid,$2) as result',[ruleOwner,rulePreviewId]))[0].result.status,'saved','actual Money rule import safely undoes its own rule and account effects');
  const ruleUndoState=(await rows('select state from public.account_rule_states where owner_id=$1::uuid',[ruleOwner]))[0].state;
  check(ruleUndoState.rules,[],'actual Money rule undo removes imported rule effects');
  check(ruleUndoState.revision,2,'actual Money rule undo preserves monotonic revision history');

  // Compile the application's real pending-data SQL against synthetic PostgreSQL only.
  // These constants are passed directly to db.query; no production query helper is called.
  const pendingIdsFor=async(who)=>(await rows(CURRENT_FEATURE_IDS_SQL,[who]))[0].ids;
  const receiptIdsFor=async(who,id)=>rows(`${PENDING_RECEIPT_SELECT_SQL} where r.owner_id=$1::uuid and r.id=$2`,[who,id]);
  const activeNativeIds=await pendingIdsFor(destination);
  check(Object.keys(activeNativeIds.accounting).length,5,'pending SQL enumerates all accounting domains');
  check(Object.keys(activeNativeIds.native).length,14,'pending SQL enumerates twelve native tables plus rule/binding aggregates');
  const initialNativeReceipt=(await receiptIdsFor(destination,importId))[0];
  check(initialNativeReceipt.created_ids.native.budgets.length,1,'pending receipt records originally imported budget identity');
  check(initialNativeReceipt.created_ids.native.about_me,[],'pending receipt never claims preserved-only managed-account note');
  check(initialNativeReceipt.created_ids.accounting.accounts,[],'native-only receipt never claims pre-existing or absent core accounts');
  check(activeNativeIds.native.budgets.length,1,'current feature SQL finds the imported active destination budget');
  const moneyReceiptIds=(await receiptIdsFor(moneyDestination,moneyImportId))[0];
  check(moneyReceiptIds.created_ids.native.about_me.length,5,'receipt created IDs count only five imported notes');
  check((await pendingIdsFor(moneyDestination)).native.about_me.length,1,'current IDs retain the pre-existing note after import undo');
  check(moneyReceiptIds.created_ids.native.about_me.includes((await pendingIdsFor(moneyDestination)).native.about_me[0]),false,'receipt creation identities never claim pre-existing destination note');
  const recoverySource=(await receiptIdsFor(recoveryOwner,recoverySourceId))[0];
  const recoveryChildren=await rows(`${PENDING_RECEIPT_SELECT_SQL} where r.owner_id=$1::uuid and r.activation_of=any($2::text[])`,[recoveryOwner,[recoverySourceId]]);
  check(recoverySource.created_ids.native.budgets,[],'older core-only source receipt claims no activated native budget');
  check(recoveryChildren.length,1,'pending SQL links activation child only to its original source receipt');
  check(recoveryChildren[0].created_ids.native.budgets.length,1,'activation child records newly activated native budget ID');
  check(recoveryChildren[0].undone_at!==null,true,'pending SQL preserves activation undo marker');
  check((await pendingIdsFor(recoveryOwner)).native.budgets,[],'current IDs show activation-undo removed budget effects');
  check(await receiptIdsFor(moneyDestination,importId),[],'pending source receipt selection remains owner scoped');
  const recoveredRuleReceipt=(await receiptIdsFor(ruleOwner,rulePreviewId))[0];
  check(recoveredRuleReceipt.created_ids.accounting.accounts.length,2,'pending core IDs are after-state minus before-state accounts');
  check(recoveredRuleReceipt.created_ids.native.account_rules.length,1,'pending custom aggregate IDs include only newly imported rule');
  check(recoveredRuleReceipt.created_ids.native.account_bindings,[],'pending custom aggregate IDs never invent an SMS binding');
  check((await pendingIdsFor(ruleOwner)).native.account_rules,[],'current custom IDs show undone rule effects absent');
  check((await pendingIdsFor(ruleOwner)).accounting.accounts,[],'current core IDs show undone imported accounts absent');
  await rows('delete from public.budgets where owner_id=$1::uuid',[destination]);
  const afterUserDeletion=await pendingIdsFor(destination);
  check(afterUserDeletion.native.budgets,[],'pending live IDs reflect later user-deleted native record');
  check((await receiptIdsFor(destination,importId))[0].created_ids.native.budgets.length,1,'receipt preserves historical creation identity after user deletion');
  check(afterUserDeletion.native.investments.length,1,'later budget deletion does not affect another native feature');
  const differenceOwner='00000000-0000-4000-8000-000000000007';
  await rows('insert into auth.users(id) values($1::uuid)',[differenceOwner]);
  const priorAccount={id:'synthetic-existing-account',label:'Synthetic existing',provider:'Fixture',currency:'GHS',includeInCash:true,createdAt:moneyAt};
  const addedAccount={...priorAccount,id:'synthetic-added-account',label:'Synthetic added'};
  const differenceBefore={ownerId:differenceOwner,revision:1,accounts:[priorAccount],movements:[],snapshots:[],transfers:[],settlements:[],audit:[]};
  const differenceAfter={...differenceBefore,revision:2,accounts:[priorAccount,addedAccount]};
  const priorRule={id:'b0000000-0000-4000-8000-000000000001',accountId:priorAccount.id,matchMode:'exact',merchantExact:'synthetic prior',direction:'out',category:'Food',active:true,priority:1,effectiveFrom:moneyAt,createdAt:moneyAt,revision:1};
  const addedRule={...priorRule,id:'b0000000-0000-4000-8000-000000000002',accountId:addedAccount.id,merchantExact:'synthetic added'};
  const priorBinding={id:'b0000000-0000-4000-8000-000000000003',accountId:priorAccount.id,provider:'momo',accountSuffix:'1111',currency:'GHS',active:false,createdAt:moneyAt,revision:1};
  const addedBinding={...priorBinding,id:'b0000000-0000-4000-8000-000000000004',accountId:addedAccount.id,accountSuffix:'2222'};
  await rows(`insert into public.finance_import_receipts(owner_id,id,archive_id,archive,summary,before_state,after_state,source_version_after,native_plan,native_before) values($1::uuid,'synthetic-set-difference',$2,$3::jsonb,'{}'::jsonb,$4::jsonb,$5::jsonb,'synthetic',$6::jsonb,$7::jsonb)`,[differenceOwner,moneyArchive.archiveId,JSON.stringify(moneyArchive),JSON.stringify(differenceBefore),JSON.stringify(differenceAfter),JSON.stringify({tables:{},accountRules:{state:{ownerId:differenceOwner,revision:2,rules:[priorRule,addedRule],bindings:[priorBinding,addedBinding]}}}),JSON.stringify({accountRules:{state:{ownerId:differenceOwner,revision:1,rules:[priorRule],bindings:[priorBinding]}}})]);
  const differenceIds=(await receiptIdsFor(differenceOwner,'synthetic-set-difference'))[0].created_ids;
  check(differenceIds.accounting.accounts,[addedAccount.id],'pending core EXCEPT excludes pre-existing account identities');
  check(differenceIds.native.account_rules,[addedRule.id],'pending rule EXCEPT excludes pre-existing rule identities');
  check(differenceIds.native.account_bindings,[addedBinding.id],'pending binding EXCEPT excludes pre-existing binding identities');


  process.stdout.write(`Portability export SQL: ${assertions} synthetic assertions passed across ${migrations.length} actual migrations.\n`);
} finally { await db.close(); }
