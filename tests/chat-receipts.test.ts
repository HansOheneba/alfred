import { readdirSync, readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/chat/route";
import { lineUndone } from "@/app/chat/chat-panel";
import type { SaveReceipt } from "@/lib/finance/action-router";

// Found by running the real app as a new person: a payment taken back with Undo read "Saved" on its
// line again once chat was reopened, because the line is stored with the message and never looked at
// what happened to the payment since.
const mocks = vi.hoisted(() => ({ auth: vi.fn(), history: vi.fn(), query: vi.fn(), log: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/lib/supabase/session", () => ({ getAuthUser: mocks.auth }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: {} }) }));
vi.mock("@/lib/accounts/settings-store", () => ({ openAccount: async () => "ready" }));
vi.mock("@/lib/accounts/supabase-directory", () => ({ createSupabaseAccountDirectory: () => ({ loadOwner: async () => null }) }));
vi.mock("@/lib/accounts/supabase-messages", () => ({ createSupabaseMessageLog: () => ({ listRecent: mocks.history }) }));
vi.mock("@/lib/log", () => ({ logError: mocks.log }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));

const OWNER = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const LUNCH = "aaaaaaaa-0000-4000-8000-000000000001";
const RENT = "aaaaaaaa-0000-4000-8000-000000000002";
const TAXI = "aaaaaaaa-0000-4000-8000-000000000003";
const THEIRS = "aaaaaaaa-0000-4000-8000-000000000004";
const BUDGET = "bbbbbbbb-0000-4000-8000-000000000001";
let db: PGlite;

const receipt = (transactionId: string, item: string): SaveReceipt => ({ transactionId, item, amount: "40.00", currency: "PLN", category: "Food", date: "2026-12-02" });
const said = (id: string, receipts: SaveReceipt[]) => ({ id, role: "assistant" as const, body: "Recorded.", channel: "web" as const, createdAt: `2026-12-02T09:00:0${id.length % 10}.000Z`, clientId: null, receipts });

async function payment(id: string, owner: string, status: "active" | "deleted") {
  await db.query(
    `insert into public.transactions (transaction_id, created_at, transaction_date, user_id, owner_id, type, amount, currency, category, description, payment_method, notes, status, updated_at, source_update_id)
     values ($1, now(), '2026-12-02', $2::text, $2::uuid, 'expense', 40, 'PLN', 'Food', 'Lunch', '', '', $3, now(), $4)`,
    [id, owner, status, `t:${id}`],
  );
}

async function historyOf(part?: string) {
  const response = await GET(new Request(`https://alfred.test/api/chat${part ? `?part=${part}` : ""}`));
  expect(response.status).toBe(200);
  return (await response.json()).messages as { id: string; receipts?: SaveReceipt[]; receiptsGone?: boolean }[];
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
  for (const file of readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql") && !/ \d+\.sql$/.test(name)).sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  await db.query("insert into auth.users(id) values($1::uuid),($2::uuid)", [OWNER, OTHER]);
  await payment(LUNCH, OWNER, "active");
  await payment(RENT, OWNER, "deleted");
  await payment(TAXI, OWNER, "active");
  await payment(THEIRS, OTHER, "active");
}, 120_000);
afterAll(async () => { await db.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ id: OWNER, email: "person@example.test" });
  mocks.query.mockImplementation(async (_settings: unknown, text: string, values: unknown[] = []) => (await db.query(text, values)).rows);
});

describe("a saved line in chat, after the conversation is opened again", () => {
  it.each([undefined, "history"])("says a payment that was undone is undone, not saved (%s)", async (part) => {
    mocks.history.mockResolvedValue([said("kept", [receipt(LUNCH, "Lunch")]), said("undone", [receipt(RENT, "Rent")])]);
    const [kept, undone] = await historyOf(part);
    expect(kept.receipts).toHaveLength(1);
    expect(kept.receiptsGone).toBeUndefined();
    expect(undone.receipts).toEqual([receipt(RENT, "Rent")]);
    expect(undone.receiptsGone).toBe(true);
  });

  it("keeps only the payments still there when some of a line's were removed", async () => {
    mocks.history.mockResolvedValue([said("two", [receipt(RENT, "Rent"), receipt(TAXI, "Taxi")])]);
    const [two] = await historyOf();
    expect(two.receipts).toEqual([receipt(TAXI, "Taxi")]);
    expect(two.receiptsGone).toBeUndefined();
  });

  it("never counts somebody else's payment, or one that was never saved, as still there", async () => {
    mocks.history.mockResolvedValue([said("theirs", [receipt(THEIRS, "Theirs")]), said("unknown", [receipt("aaaaaaaa-0000-4000-8000-00000000ffff", "Nothing")])]);
    const [theirs, unknown] = await historyOf();
    expect(theirs.receiptsGone).toBe(true);
    expect(unknown.receiptsGone).toBe(true);
  });

  it("leaves a line alone when its id isn't a payment's", async () => {
    mocks.history.mockResolvedValue([said("odd", [receipt("row-17", "Old")])]);
    const [odd] = await historyOf();
    expect(odd.receipts).toEqual([receipt("row-17", "Old")]);
    expect(odd.receiptsGone).toBeUndefined();
  });

  it("leaves a budget's line alone: it has no payment behind it", async () => {
    const budget = { ...receipt(BUDGET, "Food budget set to 300 zł for December"), budget: { period: "2026-12", previous: null } };
    mocks.history.mockResolvedValue([said("budget", [budget])]);
    const [line] = await historyOf();
    expect(line.receipts).toEqual([budget]);
    expect(line.receiptsGone).toBeUndefined();
  });

  it("looks once for the whole history, and not at all when nothing was saved", async () => {
    const { ACTIVE_RECEIPTS_SQL } = await import("@/lib/web/chat-receipts");
    mocks.history.mockResolvedValue([said("a", [receipt(LUNCH, "Lunch")]), said("b", [receipt(RENT, "Rent")]), said("c", [receipt(LUNCH, "Lunch")])]);
    await historyOf();
    const looks = () => mocks.query.mock.calls.filter(([, text]) => text === ACTIVE_RECEIPTS_SQL);
    expect(looks()).toHaveLength(1);
    expect(looks()[0][2]).toEqual([OWNER, [LUNCH, RENT]]);
    mocks.query.mockClear();
    mocks.history.mockResolvedValue([{ id: "plain", role: "assistant", body: "Hello.", channel: "web", createdAt: "2026-12-02T09:00:00.000Z", clientId: null }]);
    await historyOf();
    expect(looks()).toHaveLength(0);
  });

  it("still shows the conversation when that look fails", async () => {
    const { ACTIVE_RECEIPTS_SQL } = await import("@/lib/web/chat-receipts");
    mocks.query.mockImplementation(async (_settings: unknown, text: string, values: unknown[] = []) => {
      if (text === ACTIVE_RECEIPTS_SQL) throw new Error("database away");
      return (await db.query(text, values)).rows;
    });
    mocks.history.mockResolvedValue([said("undone", [receipt(RENT, "Rent")])]);
    const [line] = await historyOf();
    expect(line.receipts).toEqual([receipt(RENT, "Rent")]);
    expect(line.receiptsGone).toBeUndefined();
  });
});

describe("the line itself", () => {
  const message = { id: "m1", receipts: [receipt(RENT, "Rent")] };
  it("reads as taken back when Undo was tapped on it in this visit", () => {
    expect(lineUndone(message, new Set([`${RENT}m1`]))).toBe(true);
    expect(lineUndone(message, new Set())).toBe(false);
  });
  it("reads as taken back when its payments are gone, however that happened", () => {
    expect(lineUndone({ ...message, receiptsGone: true }, new Set())).toBe(true);
  });
});
