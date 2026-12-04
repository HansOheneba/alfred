import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseSettings } from "@/lib/config";
import { browserAccountingState } from "@/lib/finance/accounting/browser-state";
import { loadAccountingState, saveAccountingAction } from "@/lib/finance/accounting/persisted-store";
import { applyAccountingAction } from "@/lib/finance/accounting/reducer";
import { emptyAccountingState, type AccountingState } from "@/lib/finance/accounting/types";
import { confirmFinanceImport, previewFinanceImport, undoFinanceImport } from "@/lib/portability/service";
import { journeyArchive } from "./fixtures/portability/journey-archive";

// Synthetic owners and records only. PGlite, no network.
const transport = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: transport.query }));
const settings = {} as SupabaseSettings;
const OWNER = "51000000-0000-4000-8000-000000000001", IMPORTER = "51000000-0000-4000-8000-000000000002", OTHER = "51000000-0000-4000-8000-000000000003";
const AT = "2026-11-30T12:00:00.000Z", MIGRATION = "20261130130000_lighter_accounting_reads.sql";
let db: PGlite;

const one = async <T,>(sql: string, values: unknown[] = []) => (await db.query<{ value: T }>(sql, values)).rows[0]?.value;
const version = (owner: string) => one<string>("select public.alfred_accounting_source_version($1::uuid) as value", [owner]);
const record = async (owner = OWNER) => (await one<AccountingState>("select state as value from accounting_states where owner_id=$1::uuid", [owner]))!;
const copies = async (owner = OWNER) => (await db.query<{ revision: number; label: string }>("select revision::int, before#>>'{accounts,0,label}' as label from accounting_undo where owner_id=$1::uuid order by revision", [owner])).rows;

function ledger(edits: number): AccountingState {
  let state: AccountingState = { ...emptyAccountingState(OWNER), accounts: [{ id: "cash", label: "Label 0", provider: "Synthetic", currency: "GHS", includeInCash: true, createdAt: AT }] };
  for (let index = 1; index <= edits; index += 1) {
    state = applyAccountingAction(state, { type: "update_account", accountId: "cash", changes: { label: `Label ${index}` }, expectedRevision: state.revision, requestId: `synthetic-edit:${index}` }, AT);
  }
  return state;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
  for (const file of readdirSync("supabase/migrations").filter((file) => file.endsWith(".sql") && file < MIGRATION).sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  transport.query.mockImplementation(async (_settings, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
  await db.query("insert into auth.users(id) values($1::uuid),($2::uuid),($3::uuid)", [OWNER, IMPORTER, OTHER]);
  await db.query("insert into profiles(id) values($1::uuid),($2::uuid),($3::uuid) on conflict do nothing", [OWNER, IMPORTER, OTHER]);

  // Before the migration: a saved record with full copies, and a confirmed import.
  const state = ledger(3);
  await db.query("insert into accounting_states(owner_id,revision,state) values($1::uuid,$2,$3::jsonb)", [OWNER, state.revision, JSON.stringify(state)]);
  const preview = await previewFinanceImport(settings, IMPORTER, await journeyArchive("2026-11-30"));
  await confirmFinanceImport(settings, IMPORTER, preview.id);

  await db.exec(readFileSync(`supabase/migrations/${MIGRATION}`, "utf8"));
}, 60_000);
afterAll(async () => { await db?.close(); });

describe("undo copies kept apart", () => {
  it("moves the copies already saved out of the record, keeping each one by revision", async () => {
    expect(await record()).toEqual(browserAccountingState(ledger(3)));
    expect(await copies()).toEqual([{ revision: 1, label: "Label 0" }, { revision: 2, label: "Label 1" }, { revision: 3, label: "Label 2" }]);
  });

  it("undoes from the kept copy, then keeps the undo's own copy", async () => {
    const saved = await saveAccountingAction(settings, OWNER, { type: "undo", expectedRevision: 3, requestId: "synthetic-undo" });
    expect(saved.state.accounts[0].label).toBe("Label 2");
    expect((await record()).audit.every((entry) => entry.before.accounts.length === 0)).toBe(true);
    expect((await copies()).at(-1)).toEqual({ revision: 4, label: "Label 3" });
  });

  it("undoes the very first change on an empty ledger", async () => {
    const created = await saveAccountingAction(settings, OTHER, { type: "create_account", account: { id: "first", label: "Synthetic first", provider: "Synthetic", currency: "GHS", includeInCash: true }, expectedRevision: 0, requestId: "synthetic-first" });
    expect(created.state.accounts).toHaveLength(1);
    expect(await copies(OTHER)).toEqual([]);
    const undone = await saveAccountingAction(settings, OTHER, { type: "undo", expectedRevision: 1, requestId: "synthetic-first-undo" });
    expect(undone.state.accounts).toEqual([]);
    expect((await copies(OTHER)).map((row) => row.label)).toEqual(["Synthetic first"]);
  });

  it("drops copies whose entries leave the 50-entry history", async () => {
    for (let index = 0; index < 50; index += 1) {
      const { state } = await loadAccountingState(settings, OWNER);
      await saveAccountingAction(settings, OWNER, { type: "update_account", accountId: "cash", changes: { label: `Later ${index}` }, expectedRevision: state.revision, requestId: `synthetic-later:${index}` });
    }
    const kept = await copies(), audit = (await record()).audit;
    expect(kept).toHaveLength(50);
    expect(kept.map((row) => row.revision)).toEqual(audit.map((entry) => entry.revision));
  });
});

describe("source version counter", () => {
  it("still lets an import made before the migration be undone", async () => {
    const [receipt] = (await db.query<{ id: string }>("select id from finance_import_receipts where owner_id=$1::uuid", [IMPORTER])).rows;
    expect(await one("select source_version_after as value from finance_import_receipts where owner_id=$1::uuid", [IMPORTER])).toBe("c:0");
    expect(await version(IMPORTER)).toBe("c:0");
    expect((await undoFinanceImport(settings, IMPORTER, receipt.id)).undoneAt).toBeTruthy();
  });

  it("changes when a payment or bank text changes and only for that owner", async () => {
    const start = await version(OTHER), owner = await version(OWNER);
    await db.query(`insert into transactions(transaction_id,created_at,transaction_date,user_id,owner_id,type,amount,currency,category,description,status,updated_at,source_update_id)
      values('52000000-0000-4000-8000-000000000001',now(),current_date,$1::text,$1::uuid,'expense',10,'GHS','Food','Synthetic lunch','active',now(),'synthetic-1')`, [OTHER]);
    const inserted = await version(OTHER);
    expect(inserted).not.toBe(start);
    await db.query("update transactions set description='Synthetic lunch' where owner_id=$1::uuid", [OTHER]);
    expect(await version(OTHER)).toBe(inserted);
    await db.query("update transactions set description='Synthetic dinner' where owner_id=$1::uuid", [OTHER]);
    const updated = await version(OTHER);
    expect(updated).not.toBe(inserted);
    await db.query("delete from transactions where owner_id=$1::uuid", [OTHER]);
    expect(await version(OTHER)).not.toBe(updated);
    expect(await version(OWNER)).toBe(owner);
  });

  it("changes for both owners when a row moves, and ignores rows with no owner", async () => {
    await db.query(`insert into transactions(transaction_id,created_at,transaction_date,user_id,owner_id,type,amount,currency,category,description,status,updated_at,source_update_id)
      values('52000000-0000-4000-8000-000000000002',now(),current_date,$1::text,$1::uuid,'expense',10,'GHS','Food','Synthetic snack','active',now(),'synthetic-2')`, [OTHER]);
    const other = await version(OTHER), owner = await version(OWNER);
    await db.query("update transactions set owner_id=$2::uuid where owner_id=$1::uuid", [OTHER, OWNER]);
    expect(await version(OTHER)).not.toBe(other);
    expect(await version(OWNER)).not.toBe(owner);
    await db.query("update transactions set owner_id=null where owner_id=$1::uuid", [OWNER]);
    await db.query("update transactions set description='Synthetic ownerless' where owner_id is null");
    expect(await one("select count(*)::int as value from accounting_source_versions where owner_id is null")).toBe(0);
  });
});
