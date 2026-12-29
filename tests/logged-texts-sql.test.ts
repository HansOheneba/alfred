import { readFileSync, readdirSync } from "node:fs";
import { EventEmitter } from "node:events";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER, type SupabaseSettings, type UserProfile } from "@/lib/config";

const transport = vi.hoisted(() => ({ connect: vi.fn(), outside: vi.fn() }));
vi.mock("node:dns/promises", () => ({ resolve4: async () => ["127.0.0.1"] }));
vi.mock("pg", () => ({
  types: { setTypeParser: vi.fn() },
  Pool: class {
    on() {}
    connect = transport.connect;
    query = transport.outside;
    async end() {}
  },
}));
import { applyLabel, ingestBankText, undoLabels, type IngestDeps } from "@/lib/bank/ingest";
import { createSupabaseBankStore } from "@/lib/bank/store";
import { newTransactionId } from "@/lib/finance/ids";
import { createSupabaseFinanceStore } from "@/lib/supabase/finance-store";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const settings: SupabaseSettings = { host: ALFRED_SUPABASE_HOST, projectRef: ALFRED_SUPABASE_PROJECT_REF,
  user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-no-network" };
const owner: UserProfile = { profileId: OWNER, telegramUserId: null, spreadsheetId: "", currency: "GHS", timezone: "Africa/Accra",
  preferredName: "Fictional", communicationPreference: "concise" };
const SPOTIFY_HOLD =
  "Transaction of GHS 33.00 earmarked on your account ending 4821 as of 11 Oct 2026 17:37 at Spotify_P47E4EAB37_STOCKHOLM_SE. Available balance is GHS 2048.22.";
const SETTLE = "GHS 33.00 has been debited to your account ending 4821 as of 13 Oct 2026 09:10. Your available balance is 2,015.22";
let db: PGlite;
let available = Promise.resolve();

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
  for (const name of readdirSync("supabase/migrations").filter(name => name.endsWith(".sql")).sort()) {
    await db.exec(readFileSync("supabase/migrations/" + name, "utf8"));
  }
  transport.connect.mockImplementation(async () => {
    const previous = available;
    let release!: () => void;
    available = new Promise<void>(resolve => { release = resolve; });
    await previous;
    return Object.assign(new EventEmitter(), { query: (text: string, values: unknown[] = []) => db.query(text, values), release });
  });
  transport.outside.mockImplementation((text: string, values: unknown[] = []) => db.query(text, values));
}, 60_000);

beforeEach(async () => {
  await db.exec("truncate auth.users cascade;");
  await db.query("insert into auth.users(id) values($1)", [OWNER]);
});
afterAll(async () => { await available; await db.close(); });

const deps = (now: string): IngestDeps => ({ bank: createSupabaseBankStore(settings), ledger: createSupabaseFinanceStore(settings), now: new Date(now), createId: newTransactionId });
const counted = async () => (await db.query<{ amount: string }>("select amount::text from transactions where status = 'active' and type = 'expense'")).rows.map((row) => row.amount);

describe("a card hold and the text that settles it, with the real database rules", () => {
  it("still counts once after 'same payment' is undone and answered again", async () => {
    const d = deps("2026-10-14T10:00:00.000Z");
    await ingestBankText(d, owner, SPOTIFY_HOLD, { channel: "shortcut" });
    const settled = (await ingestBankText(d, owner, SETTLE, { channel: "shortcut" })).outcomes[0].message;
    const first = await applyLabel(d, owner, settled.id, { kind: "skip" });
    if (!first.ok) throw new Error(first.text);
    expect(await counted()).toEqual(["33.00"]);
    await undoLabels(d, owner, first.changes);
    expect((await applyLabel(d, owner, settled.id, { kind: "skip" })).ok).toBe(true);
    expect(await counted()).toEqual(["33.00"]);
  });
});
