import { readFileSync, readdirSync } from "node:fs";
import { EventEmitter } from "node:events";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF, ALFRED_SUPABASE_USER, type SupabaseSettings } from "@/lib/config";

const hooks = vi.hoisted(() => ({ connect: vi.fn(), outside: vi.fn(), after: vi.fn(), readUnknown: vi.fn(), requireOwner: vi.fn() }));
vi.mock("node:dns/promises", () => ({ resolve4: async () => ["127.0.0.1"] }));
vi.mock("pg", () => ({ types: { setTypeParser: vi.fn() }, Pool: class { on() {} connect = hooks.connect; query = hooks.outside; async end() {} } }));
vi.mock("next/server", () => ({ after: hooks.after }));
vi.mock("@/lib/env", async (load) => ({ ...await load<typeof import("@/lib/env")>(), getDatabaseSettings: () => settings, getStudioSettings: () => ({ ai: { provider: "fixture" } }) }));
vi.mock("@/lib/web/api", async (load) => ({ ...await load<typeof import("@/lib/web/api")>(), requireOwner: hooks.requireOwner }));
vi.mock("@/lib/bank/read-unknown", async (load) => ({ ...await load<typeof import("@/lib/bank/read-unknown")>(), createUnknownTextReader: () => hooks.readUnknown }));

import { POST } from "@/app/api/ingest/sms/route";
import { GET as readTestMode, POST as switchTestMode } from "@/app/api/bank/test-mode/route";
import { GET as readLinked, POST as makeKey } from "@/app/api/bank/token/route";
import { GET as readReason, POST as changeReason } from "@/app/api/bank/reason/route";
import { POST as setAlways } from "@/app/api/bank/reason/always/route";
import { POST as restore } from "@/app/api/bank/reason/restore/route";
import { cardActions } from "@/lib/bank/card-actions";
import { readLinkPayload } from "@/lib/bank/shortcut-link";
import { shortcutAccount } from "@/lib/bank/shortcut-account";
import { newIngestToken } from "@/lib/bank/store";
import { ingestBankMessages, logOvernightTexts, releaseHeldTexts } from "@/lib/bank/service";
import { forgetEarlierKeys } from "@/lib/bank/ingest-keys";
import { recoverPaymentActivityMentions, settlePendingNotices } from "@/lib/bank/notices";
import { answerLookalike, transferQuestionFor } from "@/lib/bank/lookalikes";
import { createNotificationStore } from "@/lib/notifications/store";
import { paymentPushBody } from "@/lib/notifications/payment-copy";
import { createSupabaseBankStore } from "@/lib/bank/store";
import { createSupabaseFinanceStore } from "@/lib/supabase/finance-store";
import { transferProvider } from "@/lib/account-rules/types";
import { emptyAccountingState, type AccountingState } from "@/lib/finance/accounting/types";
import { loadAccountingState } from "@/lib/finance/accounting/persisted-store";
import { accountingReportRows } from "@/lib/finance/accounting/view";
import type { UserProfile } from "@/lib/config";
import { SMS_FILTER_TEXTS } from "./fixtures/sms-filter-texts";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const settings: SupabaseSettings = { host: ALFRED_SUPABASE_HOST, projectRef: ALFRED_SUPABASE_PROJECT_REF, user: ALFRED_SUPABASE_USER, database: "postgres", password: "synthetic-no-network" };
let db: PGlite;
let available = Promise.resolve();
let key = "";

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());");
  for (const name of readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql") && !/ \d\.sql$/.test(name)).sort()) await db.exec(readFileSync(`supabase/migrations/${name}`, "utf8"));
  hooks.connect.mockImplementation(async () => {
    const previous = available; let release!: () => void;
    available = new Promise<void>((resolve) => { release = resolve; }); await previous;
    return Object.assign(new EventEmitter(), { query: (text: string, values: unknown[] = []) => db.query(text, values), release });
  });
  hooks.outside.mockImplementation((text: string, values: unknown[] = []) => db.query(text, values));
}, 60_000);
afterAll(async () => { await available; await db.close(); });

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("No network in tests"); }));
  await db.exec("truncate auth.users cascade; truncate public.api_rate_limits;");
  await db.query("insert into auth.users(id) values($1)", [OWNER]);
  await db.query("update profiles set currency='GHS', timezone='Africa/Accra', preferred_name='Fictional' where id=$1", [OWNER]);
  const token = newIngestToken();
  key = token.token;
  await db.query("insert into ingest_tokens(owner_id, token_hash) values($1, $2)", [OWNER, token.hash]);
});

function forward(body: Record<string, unknown>, headers: Record<string, string> = {}): Promise<Response> {
  return POST(new Request("https://alfred.test/api/ingest/sms", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));
}

function phoneSends(text: string): string | null {
  const filter = JSON.parse(readFileSync("shortcuts/sms-filter.json", "utf8")) as { credential: string; payment: string; mask: { pattern: string; replacement: string } };
  if (new RegExp(filter.credential, "i").test(text) || !new RegExp(filter.payment, "i").test(text)) return null;
  return text.replace(new RegExp(filter.mask.pattern, "gi"), filter.mask.replacement);
}

const profile = (): UserProfile => ({ profileId: OWNER, telegramUserId: null, spreadsheetId: "", currency: "GHS", timezone: "Africa/Accra", preferredName: "Fictional", communicationPreference: "concise" });
async function saved(): Promise<AccountingState> { return (await loadAccountingState(settings, OWNER)).state; }

async function count(table: string): Promise<number> {
  return (await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where owner_id = $1`, [OWNER])).rows[0].n;
}

async function ledgerCounts() {
  return { messages: await count("bank_messages"), transactions: await count("transactions"), notices: await count("bank_notice_receipts"), resolutions: await count("bank_payment_resolutions"), deliveries: await count("notification_deliveries") };
}

describe("test mode", () => {
  const payment = "Payment made for GHS 25.00 to AKUA SAMPLE Current Balance: GHS 100.00 Available Balance: GHS 100.00. Reference: call 0241234567. Transaction ID: 52100000001. Fee charged: GHS0.25";
  const personal = "I still owe you the GHS 50 balance";
  const code = "Your verification code is 482913. Your GHS 20.00 balance top-up will follow.";

  it("lets only the payment leave the phone, reads it as live, and logs nothing", async () => {
    await db.query("update ingest_tokens set test_mode = true where owner_id = $1", [OWNER]);
    const sent = [payment, personal, code].map(phoneSends).filter((text): text is string => text !== null);
    expect(sent).toEqual([payment.replace("0241234567", "****4567")]);

    const before = await ledgerCounts();
    const response = await forward({ text: sent[0], receivedAt: "2026-12-04T09:00:00.000Z" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, outcome: "test", receipt: {
      dropped: false, receivedAt: "2026-12-04T09:00:00.000Z", amount: "25.00", currency: "GHS", direction: "out",
      type: "payment", status: "would_ask", counterpartyHint: "AKUA SAMPLE", fee: "0.25", transactionId: "52100000001",
    } });

    expect(await ledgerCounts()).toEqual(before);
    expect((await db.query<{ receipt: unknown }>("select receipt from sms_test_receipts where owner_id = $1", [OWNER])).rows).toHaveLength(1);
    expect(JSON.stringify((await db.query("select * from sms_test_receipts")).rows)).not.toContain("Reference");
    expect(hooks.readUnknown).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(hooks.after).not.toHaveBeenCalled();
  });

  it("treats a request marked test the same when the switch is off", async () => {
    const response = await forward({ text: payment, test: true });
    expect(await response.json()).toMatchObject({ outcome: "test", receipt: { dropped: false, amount: "25.00" } });
    expect(await count("bank_messages")).toBe(0);
  });

  it("records why a text a changed Shortcut sent would have been dropped, without keeping it", async () => {
    const before = await ledgerCounts();
    for (const text of [personal, code]) await forward({ text, test: true });
    const receipts = (await db.query<{ receipt: { dropped: boolean; reason: string } }>("select receipt from sms_test_receipts order by created_at, id")).rows.map((row) => row.receipt);
    expect(receipts).toEqual([expect.objectContaining({ dropped: true, reason: "no_payment_phrase" }), expect.objectContaining({ dropped: true, reason: "credential" })]);
    expect(JSON.stringify(receipts)).not.toContain("482913");
    expect(await ledgerCounts()).toEqual(before);
  });

  it("never asks the model about a text the rules can't read", async () => {
    const response = await forward({ text: "Credit Alert! Acct: ****5678 Amt: GHS 300.00 Desc: SALARY Bal: GHS 1,300.00", test: true });
    expect(await response.json()).toMatchObject({ receipt: { dropped: true, reason: "unread" } });
    expect(hooks.readUnknown).not.toHaveBeenCalled();
  });

  it("keeps the latest twenty receipts", async () => {
    for (let index = 0; index < 22; index += 1) await forward({ text: SMS_FILTER_TEXTS[index % 5].text, test: true });
    expect(await count("sms_test_receipts")).toBe(20);
  });
});

describe("a phone where AI may not read texts", () => {
  const unfamiliar = "Credit Alert! Acct: ****5678 Amt: GHS 300.00 Desc: SALARY Bal: GHS 1,300.00";
  const withoutAI = { "x-alfred-ai": "no" };

  it("gets back a text only AI could read: nothing asks the model, and nothing is kept or put in the log", async () => {
    const before = await ledgerCounts();
    const response = await forward({ text: unfamiliar }, withoutAI);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ ok: false, error: "needs_ai", text: expect.any(String) });
    for (const [run] of hooks.after.mock.calls) await (run as () => Promise<unknown>)();
    expect(hooks.readUnknown).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(await ledgerCounts()).toEqual(before);
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toMatch(/SALARY|300\.00/);
  });

  it("still counts as the automation working, so Settings doesn't call it broken", async () => {
    await forward({ text: unfamiliar }, withoutAI);
    for (const [run] of hooks.after.mock.calls) await (run as () => Promise<unknown>)();
    const [heard] = (await db.query<{ last_text_at: Date | null; last_empty_at: Date | null; last_text_kept: boolean }>("select last_text_at, last_empty_at, last_text_kept from ingest_tokens where owner_id = $1", [OWNER])).rows;
    expect(heard).toEqual({ last_text_at: expect.any(Date), last_empty_at: null, last_text_kept: false });
  });

  it("still logs what Alfred's own rules can read", async () => {
    expect(await (await forward({ text: SMS_FILTER_TEXTS[0].text }, withoutAI)).json()).toMatchObject({ ok: true, outcome: "logged", found: 1 });
    expect(hooks.readUnknown).not.toHaveBeenCalled();
  });

  it.each([["the shortcut and older apps, which say nothing", {}], ["anything but a plain no", { "x-alfred-ai": "yes" }]])("reads the same text with AI for %s", async (_who, headers) => {
    hooks.readUnknown.mockResolvedValue([]);
    expect((await forward({ text: unfamiliar }, headers)).status).toBe(200);
    expect(hooks.readUnknown).toHaveBeenCalledOnce();
  });
});

describe("the app's view of test mode", () => {
  beforeEach(() => hooks.requireOwner.mockResolvedValue({ settings: { supabase: settings }, profile: { profileId: OWNER } }));
  const turn = (on: boolean) => switchTestMode(new Request("https://alfred.test/api/bank/test-mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on }) }));

  it("turns test mode on, then shows what arrived as Test received, newest first", async () => {
    expect((await turn(true)).status).toBe(200);
    await forward({ text: SMS_FILTER_TEXTS[0].text });
    await forward({ text: SMS_FILTER_TEXTS[1].text });
    const body = await (await readTestMode()).json();
    expect(body).toMatchObject({ ok: true, testMode: true, receipts: [{ amount: "40.00", direction: "in" }, { amount: "25.00", direction: "out" }] });
    expect(await count("bank_messages")).toBe(0);
  });

  it("logs for real again once test mode is off", async () => {
    await turn(true);
    await turn(false);
    expect(await (await forward({ text: SMS_FILTER_TEXTS[0].text })).json()).toMatchObject({ ok: true, outcome: "logged", found: 1 });
    expect(await count("bank_messages")).toBe(1);
  });

  it("needs a forwarding key first", async () => {
    await db.query("delete from ingest_tokens where owner_id = $1", [OWNER]);
    expect((await turn(true)).status).toBe(409);
  });
});

describe("Link to my account", () => {
  beforeEach(() => hooks.requireOwner.mockResolvedValue({ settings: { supabase: settings }, profile: { profileId: OWNER } }));
  const linked = async () => ((await (await readLinked()).json()) as { linked: boolean }).linked;
  const linkPing = (token: string) => POST(new Request("https://alfred.test/api/ingest/sms", { method: "POST", headers: { authorization: `Bearer ${token}`, "x-alfred-link": "1" } }));

  it("shows linked once the shortcut's link ping arrives with the new key, without counting it as an empty run", async () => {
    const made = (await (await makeKey()).json()) as { token: string; paste: string; link: string };
    expect(readLinkPayload(made.paste)).toEqual({ key: made.token, account: shortcutAccount(OWNER) });
    expect(made.link).not.toContain(made.token);
    expect(await linked()).toBe(false);

    const response = await linkPing(made.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, outcome: "linked" });
    expect(await linked()).toBe(true);
    expect((await db.query<{ last_empty_at: string | null }>("select last_empty_at from ingest_tokens where owner_id = $1", [OWNER])).rows[0].last_empty_at).toBeNull();
  });

  it("turns on Chat mentions of each logged payment, in and out, when the shortcut links", async () => {
    await linkPing(key);
    for (const [run] of hooks.after.mock.calls) await (run as () => Promise<unknown>)();
    const prefs = (await db.query<{ payment_mentions: boolean; outgoing_mentions: boolean; payment_mentions_since: Date | null }>("select payment_mentions, outgoing_mentions, payment_mentions_since from notification_preferences where owner_id = $1", [OWNER])).rows[0];
    expect(prefs).toMatchObject({ payment_mentions: true, outgoing_mentions: true });
    expect(prefs.payment_mentions_since).not.toBeNull();
  });

  it("asks to link again after a new key, but a shortcut with the earlier key keeps working until texts are turned off", async () => {
    await linkPing(key);
    expect(await linked()).toBe(true);
    await makeKey();
    expect(await linked()).toBe(false);
    expect((await linkPing(key)).status).toBe(200);
    expect(await linked()).toBe(true);
    await forgetEarlierKeys(settings, OWNER);
    expect((await linkPing(key)).status).toBe(401);
  });

  const fromApp = (body: object = {}) => makeKey(new Request("https://alfred.test/api/bank/token", { method: "POST", headers: { authorization: "Bearer fictional.app.token", "content-type": "application/json" }, body: JSON.stringify(body) }));

  it("gives the app its own key once, and the key already in Shortcuts keeps working", async () => {
    await linkPing(key);
    const refused = await fromApp();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ ok: false, linked: true, text: "Automated logging is already on." });
    expect(await linked()).toBe(true);

    const given = await (await fromApp({ replace: true })).json();
    expect(given).toMatchObject({ ok: true, account: shortcutAccount(OWNER) });
    expect(await linked()).toBe(false);
    expect((await linkPing(given.token)).status).toBe(200);
    expect(await linked()).toBe(true);
    expect((await linkPing(key)).status).toBe(200);
    expect(await count("ingest_tokens")).toBe(1);
  });

  it("gives the app a key without asking when nothing is linked yet", async () => {
    expect((await fromApp()).status).toBe(200);
  });

  it("is not linked without a key", async () => {
    await db.query("delete from ingest_tokens where owner_id = $1", [OWNER]);
    expect(await linked()).toBe(false);
  });
});

async function waitOut(): Promise<void> {
  await db.query("update bank_messages set held_until = now() - interval '1 second' where held_until is not null");
  await releaseHeldTexts(settings, profile());
}

async function midnight(): Promise<number> {
  await waitOut();
  await db.query("update bank_messages set created_at = created_at - interval '1 day' where owner_id = $1", [OWNER]);
  return logOvernightTexts(settings, profile());
}

async function live(text: string, at: string): Promise<{ found: number; duplicates: number }> {
  const sent = phoneSends(text);
  if (sent === null) throw new Error(`The phone would keep this text: ${text}`);
  const response = await forward({ text: sent, receivedAt: at });
  expect(response.status).toBe(200);
  return response.json();
}

async function messages() {
  return (await db.query<{ source: string; direction: string; amount: string; kind: string; status: string; counterparty: string }>(
    "select source, direction, amount::text, kind, status, counterparty from bank_messages where owner_id = $1 order by occurred_at, created_at", [OWNER])).rows;
}

async function counted() {
  return (await db.query<{ type: string; category: string; amount: string }>(
    "select type, category, amount::text from transactions where owner_id = $1 and status = 'active' order by type, category, amount", [OWNER])).rows;
}

describe("the same text twice", () => {
  it("logs a MoMo payment once, by its transaction ID", async () => {
    const text = SMS_FILTER_TEXTS[0].text;
    expect(await live(text, "2026-12-04T09:00:00Z")).toMatchObject({ found: 1, duplicates: 0 });
    expect(await live(text, "2026-12-04T09:05:00Z")).toMatchObject({ found: 1, duplicates: 1 });
    expect(await messages()).toHaveLength(1);
  });

  it("logs an Absa debit once when it has no transaction ID", async () => {
    const text = "GHS 100.00 has been debited to your account ending 1234 as of 11 Nov 2026 18:33. Your available balance is 1,947.22";
    await live(text, "2026-11-11T18:34:00Z");
    expect(await live(text, "2026-11-11T18:40:00Z")).toMatchObject({ duplicates: 1 });
    expect(await messages()).toHaveLength(1);
  });

  it("logs two unrelated payments of the same amount, to different people or at different times", async () => {
    await live("Payment made for GHS 10.00 to AKUA SAMPLE Current Balance: GHS 90.00 Available Balance: GHS 90.00. Transaction ID: 52100000011.", "2026-12-04T09:00:00Z");
    await live("Payment made for GHS 10.00 to KWAME EXAMPLE Current Balance: GHS 80.00 Available Balance: GHS 80.00. Transaction ID: 52100000012.", "2026-12-04T09:01:00Z");
    await live("Transfer of GHS100 from your account ending 1234 to 233240000999 AKUA SAMPLE on 11/11/26 18:33 was successful.", "2026-11-11T18:34:00Z");
    await live("Transfer of GHS100 from your account ending 1234 to 233240000999 AKUA SAMPLE on 12/11/26 08:05 was successful.", "2026-11-12T08:06:00Z");
    expect(await messages()).toHaveLength(4);
  });
});

const MOMO = "mtn-wallet", ABSA = "absa-current", HUBTEL = "hubtel-wallet", GCB = "gcb-card";
async function ownAccounts() {
  const at = "2026-11-01T00:00:00.000Z";
  const accounts = [
    { id: MOMO, label: "MTN MoMo", provider: "MTN MoMo", suffix: "0111" },
    { id: ABSA, label: "Absa current", provider: "Absa", suffix: "1234" },
    { id: HUBTEL, label: "Hubtel wallet", provider: "Hubtel", suffix: null },
    { id: GCB, label: "GCB prepaid card", provider: "GCB", suffix: "4321" },
  ];
  const state = { ...emptyAccountingState(OWNER), accounts: accounts.map(({ id, label, provider }) => ({ id, label, provider, currency: "GHS", includeInCash: true, createdAt: at })) };
  await db.query("insert into accounting_states(owner_id, revision, state) values($1, 0, $2::jsonb)", [OWNER, JSON.stringify(state)]);
  const bindings = accounts.filter((row) => row.suffix).map((row, index) => ({ id: `00000000-0000-4000-8000-00000000000${index + 1}`, accountId: row.id, provider: transferProvider(row.provider), accountSuffix: row.suffix, currency: "GHS", active: true, createdAt: at, revision: 1 }));
  await db.query("insert into account_rule_states(owner_id, revision, state) values($1, 1, $2::jsonb)", [OWNER, JSON.stringify({ ownerId: OWNER, revision: 1, rules: [], bindings })]);
}

const momoToAbsa = {
  out: "Payment made for GHS 100.00 to ABSA BANK 0000001234 Current Balance: GHS 400.00 Available Balance: GHS 400.00. Reference: savings. Transaction ID: 52100000021. Fee charged: GHS 1.00",
  in: "GHS 100.00 has been credited to your account ending 1234 as of 04 Dec 2026 09:00. Your available balance is 2,100.00",
};
const absaToMomo = {
  out: "Transfer of GHS100 from your account ending 1234 to 233240000111 AKUA SAMPLE on 04/12/26 09:00 was successful. WALLET TxnID 17900000000021",
  in: "Payment received for GHS 100.00 from ABSA BANK Current Balance: GHS 500.00 . Available Balance: GHS 500.00. Reference: from bank. Transaction ID: 52100000022.",
};
const hubtelToMomo = {
  out: "GHS 101.00 was withdrawn from your Hubtel wallet. Available balance: GHS 99.00. Fee charged: GHS 1.00. Transaction ID: 88100000031.",
  in: "Payment received for GHS 100.00 from Credit.Inv Current Balance: GHS 600.00 . Available Balance: GHS 600.00. Reference: wallet. Transaction ID: 52100000031.",
};
const cardToMomo = {
  out: "Dear AKUA SAMPLE. Your Prepaid Card 4321 has been debited with amount of : 50.00 GHANA CEDIS. Your balance is 20.00",
  in: "Payment received for GHS 50.00 from GCB PREPAID 5000004321 Current Balance: GHS 650.00 . Available Balance: GHS 650.00. Reference: card to wallet. Transaction ID: 52100000041.",
};

describe("money moving between the person's own accounts", () => {
  beforeEach(ownAccounts);

  it.each([
    ["MoMo to bank", momoToAbsa, [{ type: "expense", category: "Fees", amount: "1.00" }]],
    ["bank to MoMo", absaToMomo, []],
    ["Hubtel wallet to MoMo, fee inside the total", hubtelToMomo, [{ type: "expense", category: "Fees", amount: "1.00" }]],
    ["card to MoMo", cardToMomo, []],
  ])("%s logs one transfer and only the fee as spending, whichever side arrives first", async (_label, pair, spending) => {
    for (const order of [[pair.out, pair.in], [pair.in, pair.out]]) {
      await db.exec("truncate bank_messages cascade; truncate transactions cascade; truncate accounting_events cascade;");
      await db.query("update accounting_states set revision = 0, state = jsonb_set(jsonb_set(state, '{transfers}', '[]'::jsonb), '{revision}', '0'::jsonb) where owner_id = $1", [OWNER]);
      await live(order[0], "2026-12-04T09:00:00Z");
      await live(order[1], "2026-12-04T09:02:00Z");
      expect((await messages()).map((row) => [row.direction, row.kind, row.status])).toEqual(expect.arrayContaining([["out", "transfer_own", "transfer"], ["in", "transfer_own", "transfer"]]));
      expect((await saved()).transfers).toHaveLength(1);
      expect(await counted()).toEqual(spending);
    }
  });

  for (const [name, text] of [
    ["the person's own MoMo number", absaToMomo.out],
    ["someone else's number", "Transfer of GHS100 from your account ending 1234 to 233240000999 KWAME EXAMPLE on 04/12/26 09:00 was successful. WALLET TxnID 17900000000051"],
  ] as const) {
    it(`logs one side alone that goes to ${name} as money out and asks, then stops asking at midnight`, async () => {
      await live(text, "2026-12-04T09:00:00Z");
      await waitOut();
      expect(await messages()).toEqual([expect.objectContaining({ kind: "payment", status: "needs_label" })]);
      expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "100.00" }]);
      expect(await midnight()).toBe(1);
      expect(await messages()).toEqual([expect.objectContaining({ kind: "payment", status: "recorded" })]);
      expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "100.00" }]);
    });
  }

  it("never pairs two sides on equal amounts alone: each is logged as money out and money in", async () => {
    await live("Payment made for GHS 70.00 to KWAME EXAMPLE Current Balance: GHS 330.00 Available Balance: GHS 330.00. Transaction ID: 52100000061.", "2026-12-04T09:00:00Z");
    await live("GHS 70.00 has been credited to your account ending 1234 as of 04 Dec 2026 09:01. Your available balance is 2,170.00", "2026-12-04T09:01:00Z");
    await midnight();
    expect((await messages()).every((row) => row.kind === "payment" && row.status === "recorded")).toBe(true);
    expect((await saved()).transfers).toHaveLength(0);
    expect(await counted()).toEqual(expect.arrayContaining([{ type: "expense", category: "Money out", amount: "70.00" }, { type: "income", category: "Money in", amount: "70.00" }]));
    expect(await counted()).toHaveLength(2);
  });
});

describe("money moving between the person's own money, with no saved accounts", () => {
  const absaDebitToMomo = {
    out: "GHS 100.00 has been debited to your account ending 1234 as of 04 Dec 2026 09:00. Your available balance is 1,900.00",
    in: "Payment received for GHS 100.00 from Credit.Inv Current Balance: GHS 500.00 . Available Balance: GHS 500.00. Reference: . Transaction ID: 52100000071.",
  };

  it.each([
    ["MoMo to bank, the bank named on the MoMo side", momoToAbsa, [{ type: "expense", category: "Fees", amount: "1.00" }]],
    ["bank to MoMo, the bank named on the MoMo side", absaToMomo, []],
    ["bank to MoMo, arriving from Credit.Inv", absaDebitToMomo, []],
    ["Hubtel wallet to MoMo, fee inside the total", hubtelToMomo, [{ type: "expense", category: "Fees", amount: "1.00" }]],
    ["card to MoMo, the card's last digits on the MoMo side", cardToMomo, []],
  ])("%s logs one transfer and only the fee as spending, whichever side arrives first", async (_label, pair, spending) => {
    for (const order of [[pair.out, pair.in], [pair.in, pair.out]]) {
      await db.exec("truncate bank_messages cascade; truncate transactions cascade;");
      await db.query("update profiles set account_names = '' where id = $1", [OWNER]);
      await live(order[0], "2026-12-04T09:00:00Z");
      await live(order[1], "2026-12-04T09:02:00Z");
      expect((await messages()).map((row) => [row.direction, row.kind, row.status])).toEqual(expect.arrayContaining([["out", "transfer_own", "transfer"], ["in", "transfer_own", "transfer"]]));
      expect(await counted()).toEqual(spending);
      expect(await count("accounting_states")).toBe(0);
    }
  });

  it("never pairs two sides on equal amounts alone", async () => {
    await live("Payment made for GHS 70.00 to KWAME EXAMPLE Current Balance: GHS 330.00 Available Balance: GHS 330.00. Transaction ID: 52100000061.", "2026-12-04T09:00:00Z");
    await live("GHS 70.00 has been credited to your account ending 1234 as of 04 Dec 2026 09:01. Your available balance is 2,170.00", "2026-12-04T09:01:00Z");
    await midnight();
    expect((await messages()).every((row) => row.kind === "payment" && row.status === "recorded")).toBe(true);
    expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "70.00" }, { type: "income", category: "Money in", amount: "70.00" }]);
  });

  it("pairs neither side when two texts could each be the other half", async () => {
    await live(absaDebitToMomo.in, "2026-12-04T09:00:00Z");
    await live(absaDebitToMomo.in.replace("52100000071", "52100000072").replace("500.00", "600.00").replace("500.00", "600.00"), "2026-12-04T09:01:00Z");
    await live(absaDebitToMomo.out, "2026-12-04T09:02:00Z");
    expect((await messages()).every((row) => row.kind === "payment")).toBe(true);
  });

  it("never pairs two texts from the same account", async () => {
    await live("GHS 40.00 has been debited to your account ending 1234 as of 04 Dec 2026 09:00. Your available balance is 1,960.00", "2026-12-04T09:00:00Z");
    await live("GHS 40.00 has been credited to your account ending 1234 as of 04 Dec 2026 09:01. Your available balance is 2,000.00", "2026-12-04T09:01:00Z");
    expect((await messages()).every((row) => row.kind === "payment")).toBe(true);
  });

  it("remembers the name on a proven transfer, so a later single side to that name is the person's own money", async () => {
    await live(absaToMomo.out, "2026-12-04T09:00:00Z");
    await live(absaToMomo.in, "2026-12-04T09:01:00Z");
    expect((await db.query<{ account_names: string }>("select account_names from profiles where id = $1", [OWNER])).rows[0].account_names).toBe("Akua Sample");
    await db.exec("truncate bank_messages cascade; truncate transactions cascade;");
    await live("Payment received for GHS 30.00 from AKUA SAMPLE Current Balance: GHS 530.00 . Available Balance: GHS 530.00. Reference: . Transaction ID: 52100000081.", "2026-12-05T10:00:00Z");
    expect(await messages()).toEqual([expect.objectContaining({ kind: "transfer_own", status: "transfer" })]);
    expect(await counted()).toEqual([]);
  });

  it("never remembers a wallet, bank or payment rail as the person's name, so a later Credit.Inv payment is still money in", async () => {
    await live(hubtelToMomo.out, "2026-12-04T09:00:00Z");
    await live(hubtelToMomo.in, "2026-12-04T09:01:00Z");
    await live(momoToAbsa.out, "2026-12-04T09:30:00Z");
    await live(momoToAbsa.in.replace("09:00", "09:31"), "2026-12-04T09:31:00Z");
    expect((await db.query<{ account_names: string }>("select account_names from profiles where id = $1", [OWNER])).rows[0].account_names).toBe("");
    await live(absaDebitToMomo.in, "2026-12-05T10:00:00Z");
    await midnight();
    expect(await counted()).toContainEqual({ type: "income", category: "Money in", amount: "100.00" });
  });

  it("shows the first side as Pending at once, then turns that card into the move when the other side comes", async () => {
    const now = new Date();
    await db.query("insert into notification_preferences(owner_id,payment_mentions,payment_mentions_since,outgoing_mentions,outgoing_mentions_since) values($1,true,$2,true,$2)", [OWNER, new Date(now.getTime() - 3_600_000).toISOString()]);
    await live(hubtelToMomo.out, new Date(now.getTime() - 120_000).toISOString());
    await recoverPaymentActivityMentions(settings, OWNER, now);
    const first = (await db.query<{ body: string; meta: { notice: { pending?: true }; paymentNotice: { requiresPurpose: boolean } } }>("select body, meta from messages where owner_id = $1", [OWNER])).rows;
    expect(first.map((row) => [row.body, row.meta.notice.pending, row.meta.paymentNotice.requiresPurpose])).toEqual([["Logged GH₵101.00 to Hubtel wallet.", true, false]]);
    expect(await counted()).toEqual([{ type: "expense", category: "Fees", amount: "1.00" }, { type: "expense", category: "Money out", amount: "101.00" }]);
    await live(hubtelToMomo.in, new Date(now.getTime() - 60_000).toISOString());
    await recoverPaymentActivityMentions(settings, OWNER, now);
    const chat = (await db.query<{ body: string; meta: Record<string, unknown> }>("select body, meta from messages where owner_id = $1 order by created_at", [OWNER])).rows;
    expect(chat.map((row) => row.body)).toEqual(["Moved GH₵100.00 from Hubtel to MoMo · Transfer between your accounts. The GH₵1.00 fee counts as spending."]);
    expect(chat[0].meta.moved).toEqual({ amount: "100.00", currency: "GHS", from: { name: "Hubtel", source: "hubtel" }, to: { name: "MoMo", source: "momo" }, fee: "1.00" });
    expect(await count("bank_notice_receipts")).toBe(2);
    expect(await recoverPaymentActivityMentions(settings, OWNER, now)).toBe(0);
  });
});

describe("texts that arrive late", () => {
  const meter = {
    in: "Payment received for GHS 1.00 from Credit.Inv Current Balance: GHS 170.12 . Available Balance: GHS 170.12. Reference: PowerApp Balance withdrawal to FICTIONAL PERSON ****1110. Transaction ID: 52100000091.",
    out: "A withdrawal of GHs 1.00 from your ECG PowerApp balance to ****1110 (MTN) has been successfully processed",
  };
  const readsMeter = () => hooks.readUnknown.mockImplementation(async (text: string, { now }: { now: Date }) => text.includes("PowerApp balance")
    ? [{ source: "other", externalId: null, direction: "out", amount: "1.00", fee: "0.00", counterparty: "ECG PowerApp", reference: "", balance: null, occurredAt: now.toISOString(), dated: false, fingerprint: `meter-${now.toISOString()}`, raw: text }]
    : []);
  beforeEach(async () => { await db.query("update profiles set account_names = '' where id = $1", [OWNER]); readsMeter(); });

  it.each([
    ["the provider texts hours after MoMo", [meter.in, meter.out]],
    ["MoMo texts hours after the provider", [meter.out, meter.in]],
  ])("joins the late side to the earlier one, as the person's own money: %s", async (_label, order) => {
    await live(order[0], "2026-12-05T01:35:00Z");
    await live(order[1], "2026-12-05T10:00:00Z");
    expect((await messages()).map((row) => [row.direction, row.kind, row.status]).sort()).toEqual([["in", "transfer_own", "transfer"], ["out", "transfer_own", "transfer"]]);
    expect(await counted()).toEqual([]);
  });

  it("never counts a balance withdrawn to the person's own account as spending, even with no other side", async () => {
    await live(meter.out, "2026-12-05T10:00:00Z");
    expect(await messages()).toEqual([expect.objectContaining({ direction: "out", kind: "transfer_own", status: "transfer" })]);
    expect(await counted()).toEqual([]);
  });

  it("joins any provider's late side when the texts prove they belong together", async () => {
    await live(momoToAbsa.out, "2026-12-04T09:00:00Z");
    await live(momoToAbsa.in.replace("09:00", "15:00"), "2026-12-04T15:00:00Z");
    expect((await messages()).map((row) => row.kind)).toEqual(["transfer_own", "transfer_own"]);
    expect(await counted()).toEqual([{ type: "expense", category: "Fees", amount: "1.00" }]);
  });

  it("never joins texts hours apart on equal amounts or a payment rail alone", async () => {
    await live("GHS 100.00 has been debited to your account ending 1234 as of 04 Dec 2026 09:00. Your available balance is 1,900.00", "2026-12-04T09:00:00Z");
    await live("Payment received for GHS 100.00 from Credit.Inv Current Balance: GHS 500.00 . Available Balance: GHS 500.00. Reference: . Transaction ID: 52100000071.", "2026-12-04T15:00:00Z");
    await midnight();
    expect((await messages()).every((row) => row.kind === "payment" && row.status === "recorded")).toBe(true);
    expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "100.00" }, { type: "income", category: "Money in", amount: "100.00" }]);
  });

  it("never counts a balance paid out to the person as income, even with no other side", async () => {
    await live(meter.in, "2026-12-05T01:35:00Z");
    await live(meter.in.replace("52100000091", "52100000092").replaceAll("170.12", "171.12"), "2026-12-05T01:46:00Z");
    await waitOut();
    await live(meter.out, "2026-12-05T10:00:00Z");
    expect((await messages()).map((row) => row.kind)).toEqual(["transfer_own", "transfer_own", "transfer_own"]);
    expect(await counted()).toEqual([]);
  });

  it("never joins a late side that could belong to either of two earlier texts", async () => {
    const plain = meter.in.replace("PowerApp Balance withdrawal to FICTIONAL PERSON ****1110", "");
    await live(plain, "2026-12-05T01:35:00Z");
    await live(plain.replace("52100000091", "52100000092").replaceAll("170.12", "171.12"), "2026-12-05T01:46:00Z");
    await midnight();
    await live(meter.out, "2026-12-05T10:00:00Z");
    expect(await counted()).toEqual([{ type: "income", category: "Money in", amount: "1.00" }, { type: "income", category: "Money in", amount: "1.00" }]);
  });

  it("says once in Chat that the money moved, and the earlier side's message goes", async () => {
    const now = new Date();
    await db.query("insert into notification_preferences(owner_id,payment_mentions,payment_mentions_since,outgoing_mentions,outgoing_mentions_since) values($1,true,$2,true,$2)", [OWNER, new Date(now.getTime() - 12 * 3_600_000).toISOString()]);
    await live(meter.in, new Date(now.getTime() - 8 * 3_600_000).toISOString());
    await recoverPaymentActivityMentions(settings, OWNER, now);
    await live(meter.out, new Date(now.getTime() - 60_000).toISOString());
    await recoverPaymentActivityMentions(settings, OWNER, now);
    expect((await db.query<{ body: string }>("select body from messages where owner_id = $1", [OWNER])).rows.map((row) => row.body))
      .toEqual(["Moved GH₵1.00 from ECG PowerApp to MoMo · Transfer between your accounts."]);
  });

  async function chatSays(now: Date): Promise<string[]> {
    await recoverPaymentActivityMentions(settings, OWNER, now);
    return (await db.query<{ body: string }>("select body from messages where owner_id = $1 order by created_at, id", [OWNER])).rows.map((row) => row.body);
  }
  async function mentionsOn(now: Date) {
    await db.query("insert into notification_preferences(owner_id,payment_mentions,payment_mentions_since,outgoing_mentions,outgoing_mentions_since) values($1,true,$2,true,$2)", [OWNER, new Date(now.getTime() - 20 * 3_600_000).toISOString()]);
  }
  const ids = async () => (await db.query<{ id: string }>("select id::text from bank_messages where owner_id = $1 order by occurred_at, created_at", [OWNER])).rows.map((row) => row.id);
  const ago = (now: Date, hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
  const pad = (value: number) => String(value).padStart(2, "0");
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const debit = (iso: string) => { const d = new Date(iso); return `GHS 100.00 has been debited to your account ending 1234 as of ${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}. Your available balance is 1,900.00`; };
  const sameDebit = (iso: string) => { const d = new Date(iso); return `Transfer of GHS100 from your account ending 1234 to 233240000999 AKUA SAMPLE on ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${String(d.getUTCFullYear()).slice(2)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} was successful.`; };

  it("asks at midnight whether a later text is the same payment, and counts it once when it is", async () => {
    const now = new Date();
    await mentionsOn(now);
    await live(debit(ago(now, 6)), ago(now, 6));
    await waitOut();
    await chatSays(now);
    await live(sameDebit(ago(now, 0.1)), ago(now, 0.1));
    await waitOut();
    expect((await chatSays(now)).every((body) => body.includes("What was it for?"))).toBe(true);
    await midnight();
    const chat = (await db.query<{ body: string }>("select body from messages where owner_id = $1 order by created_at, id", [OWNER])).rows.map((row) => row.body);
    expect(chat.at(-1)).toMatch(/Is this the same payment as the GH₵100\.00 (?:out of|to) .+ at \d{1,2}:\d{2} [ap]m\?$/);
    expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "100.00" }, { type: "expense", category: "Money out", amount: "100.00" }]);
    const [first, late] = await ids();
    const answer = await answerLookalike(createSupabaseBankStore(settings), createSupabaseFinanceStore(settings), OWNER, late, first);
    expect(answer).toEqual({ text: "Got it. The GH₵100.00 is only counted once.", changed: true });
    expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "100.00" }]);
    expect(await answerLookalike(createSupabaseBankStore(settings), createSupabaseFinanceStore(settings), OWNER, late, first)).toMatchObject({ changed: false });
  });

  it("keeps both when they're separate payments", async () => {
    const now = new Date();
    await live(debit(ago(now, 6)), ago(now, 6));
    await waitOut();
    await live(sameDebit(ago(now, 0.1)), ago(now, 0.1));
    await midnight();
    const [, late] = await ids();
    expect(await answerLookalike(createSupabaseBankStore(settings), createSupabaseFinanceStore(settings), OWNER, late, null)).toEqual({ text: "Okay, both stay as separate payments.", changed: false });
    expect(await counted()).toHaveLength(2);
  });

  it("never asks about equal payments to different people", async () => {
    const now = new Date();
    await mentionsOn(now);
    await live("Payment made for GHS 10.00 to AKUA SAMPLE Current Balance: GHS 90.00 Available Balance: GHS 90.00. Transaction ID: 52100000011.", ago(now, 3));
    await live("Payment made for GHS 10.00 to KWAME EXAMPLE Current Balance: GHS 80.00 Available Balance: GHS 80.00. Transaction ID: 52100000012.", ago(now, 0.01));
    expect((await chatSays(now)).some((body) => body.includes("Is this"))).toBe(false);
  });

  it("asks which earlier side a late text belongs to, and makes the chosen pair the person's own money", async () => {
    const now = new Date();
    await mentionsOn(now);
    const plain = meter.in.replace("PowerApp Balance withdrawal to FICTIONAL PERSON ****1110", "");
    await live(plain, ago(now, 9));
    await live(plain.replace("52100000091", "52100000092").replaceAll("170.12", "171.12"), ago(now, 8.8));
    await midnight();
    await chatSays(now);
    await live(meter.out, ago(now, 0.01));
    expect((await chatSays(now)).at(-1)).toMatch(/Is this one of these earlier payments\?$/);
    const [first, , late] = await ids();
    const answer = await answerLookalike(createSupabaseBankStore(settings), createSupabaseFinanceStore(settings), OWNER, late, first);
    expect(answer).toEqual({ text: "Got it. Moved GH₵1.00 from ECG PowerApp to MoMo · Transfer between your accounts.", changed: true });
    expect(await counted()).toEqual([{ type: "income", category: "Money in", amount: "1.00" }]);
    expect((await messages()).map((row) => row.kind)).toEqual(["transfer_own", "payment", "transfer_own"]);
  });
});

describe("payments that don't or don't yet count", () => {
  it("never logs a declined card payment, and never asks the model about it", async () => {
    const declined = "Your card transaction of GHS 75.56 at SAMPLESTREAM has been declined due to insufficient funds. Available balance is GHS 20.00.";
    expect(phoneSends(declined)).toBeNull();
    const result = await ingestBankMessages(settings, profile(), declined, { channel: "shortcut" });
    expect(result.found).toBe(0);
    expect(await messages()).toEqual([]);
    expect(hooks.readUnknown).not.toHaveBeenCalled();
  });

  it("keeps a card hold pending, and asks before a later debit of the same amount counts", async () => {
    await live("Transaction of USD 5.99 equivalent to GHS 75.56 earmarked on your account ending 1234 as of 04 Dec 2026 09:00 at SAMPLESTREAM_P47E4EAB37_STOCKHOLM_SE. Available balance is GHS 3321.31.", "2026-12-04T09:00:00Z");
    await live("GHS 75.56 has been debited to your account ending 1234 as of 05 Dec 2026 10:00. Your available balance is 3,245.75", "2026-12-05T10:00:00Z");
    expect((await messages()).map((row) => [row.kind, row.status])).toEqual([["card_hold", "needs_label"], ["hold_settle", "needs_label"]]);
    expect(await counted()).toEqual([]);
  });
});

describe("refunds and reversals", () => {
  const purchase = "Payment made for GHS 45.00 to SAMPLE SHOP Current Balance: GHS 155.00 Available Balance: GHS 155.00. Transaction ID: 52100000071.";

  it("takes a refund off the spending it refunds", async () => {
    await db.query("insert into payee_rules(owner_id, payee_key, category, description) values($1, 'sample shop', 'Personal', '')", [OWNER]);
    await live(purchase, "2026-12-01T12:00:00Z");
    await live("Refund of GHS 45.00 from SAMPLE SHOP has been credited to your wallet. Current Balance: GHS 200.00. Transaction ID: 52100000072.", "2026-12-03T08:00:00Z");
    expect(await counted()).toEqual([{ type: "expense", category: "Personal", amount: "-45.00" }, { type: "expense", category: "Personal", amount: "45.00" }]);
  });

  it("logs a reversal with nothing to match as money in, marked as a refund", async () => {
    await live("Your transaction of GHS 25.00 to KWAME EXAMPLE has been reversed. Current Balance: GHS 225.00. Transaction ID: 52100000081.", "2026-12-03T08:00:00Z");
    expect(await counted()).toEqual([{ type: "income", category: "Refund", amount: "25.00" }]);
  });
});

describe("money into or out of a Hubtel wallet", () => {
  const described = async () => (await db.query<{ description: string }>("select description from transactions where owner_id = $1 and status = 'active'", [OWNER])).rows.map((row) => row.description);

  it("names a deposit by what the text says it was, never after the wallet itself", async () => {
    await live("GHS 600.00 was deposited into your Hubtel wallet. Available balance is now GHS 7,233.65. Reference: Payroll withdrawal payout", "2026-12-06T00:37:24Z");
    await midnight();
    expect(await described()).toEqual(["Payroll withdrawal payout"]);
  });

  it("says Into Hubtel when the deposit gives no reason", async () => {
    await live("GHS 40.00 was deposited into your Hubtel wallet. Available balance is now GHS 140.00.", "2026-12-06T00:37:24Z");
    await midnight();
    expect(await described()).toEqual(["Into Hubtel"]);
  });
});

describe("a text that may be one side of a transfer waits for its other side", () => {
  const notices = async (now: Date) => {
    await recoverPaymentActivityMentions(settings, OWNER, now);
    await settlePendingNotices(settings, OWNER, async (id) => asked.push(id));
    return (await db.query<{ body: string }>("select body from messages where owner_id = $1 order by created_at, id", [OWNER])).rows.map((row) => row.body);
  };
  const mentionsOn = (now: Date) => db.query("insert into notification_preferences(owner_id,payment_mentions,payment_mentions_since,outgoing_mentions,outgoing_mentions_since) values($1,true,$2,true,$2)", [OWNER, new Date(now.getTime() - 3_600_000).toISOString()]);
  const asked: string[] = [];
  beforeEach(() => { asked.length = 0; });
  const minutesAgo = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

  it.each([["MoMo first", [hubtelToMomo.in, hubtelToMomo.out]], ["Hubtel first", [hubtelToMomo.out, hubtelToMomo.in]]])("shows the first side as Pending, then one card once both are in: %s", async (_, [first, second]) => {
    const now = new Date();
    await mentionsOn(now);
    await live(first, minutesAgo(now, 2));
    expect(await notices(now)).toEqual([expect.stringMatching(/^Logged GH₵10[01]\.00 (?:from|to) .*\.$/)]);
    expect((await db.query<{ state: string }>("select r.state from bank_messages b, alfred_bank_notice_readiness(b.owner_id, b.id, now()) r where b.owner_id = $1", [OWNER])).rows).toEqual([{ state: "ready" }]);
    await live(second, minutesAgo(now, 1));
    expect(await notices(now)).toEqual(["Moved GH₵100.00 from Hubtel to MoMo · Transfer between your accounts. The GH₵1.00 fee counts as spending."]);
    expect(await counted()).toEqual([{ type: "expense", category: "Fees", amount: "1.00" }]);
    expect((await db.query("select 1 from bank_messages where held_until is not null")).rows).toEqual([]);
  });

  it("asks what a Credit.Inv credit still alone after the wait was for, logs it on arrival, then asks once whether they moved it", async () => {
    const now = new Date();
    await mentionsOn(now);
    await live(hubtelToMomo.in, minutesAgo(now, 4));
    expect(await notices(now)).toEqual(["Logged GH₵100.00 from Credit.Inv."]);
    const card = async () => (await db.query<{ id: string; meta: { notice: { pending?: true }; receipts?: unknown[]; paymentNotice: { requiresPurpose: boolean } } }>("select id::text, meta from messages where owner_id = $1", [OWNER])).rows;
    const [pending] = await card();
    await waitOut();
    expect(await notices(now)).toEqual(["Logged GH₵100.00 from Credit.Inv. What was it for?"]);
    const [waiting] = await card();
    expect(waiting.id).toBe(pending.id);
    expect(waiting.meta.notice.pending).toBeUndefined();
    expect(waiting.meta.paymentNotice.requiresPurpose).toBe(true);
    expect(waiting.meta.receipts).toEqual([expect.objectContaining({ category: "Money in", amount: "100.00" })]);
    const once = [{ type: "income", category: "Money in", amount: "100.00" }];
    expect(await counted()).toEqual(once);
    expect(await midnight()).toBe(1);
    expect(await counted()).toEqual(once);
    const [settled] = await card();
    expect(settled.id).toBe(pending.id);
    expect(settled.meta.paymentNotice.requiresPurpose).toBe(false);
    expect(settled.meta.receipts).toHaveLength(1);
    expect((await db.query<{ body: string }>("select body from messages where owner_id = $1", [OWNER])).rows.map((row) => row.body))
      .toEqual(["Logged GH₵100.00 from Credit.Inv · Money in."]);
    const [id] = (await db.query<{ id: string }>("select id::text from bank_messages where owner_id = $1", [OWNER])).rows.map((row) => row.id);
    expect(await transferQuestionFor(createSupabaseBankStore(settings), OWNER, id, "Africa/Accra")).toBeNull();
    expect(await answerLookalike(createSupabaseBankStore(settings), createSupabaseFinanceStore(settings), OWNER, id, null)).toEqual({ text: "Okay, it stays as money in.", changed: false });
    expect(await counted()).toHaveLength(1);
    const answer = await answerLookalike(createSupabaseBankStore(settings), createSupabaseFinanceStore(settings), OWNER, id, "+");
    expect(answer).toEqual({ text: "Got it. GH₵100.00 · Transfer between your accounts.", changed: true });
    expect(await counted()).toEqual([]);
  });

  it("sends one notification when the first side arrives, and none when the other side joins it", async () => {
    const now = new Date();
    await mentionsOn(now);
    await db.query("update notification_preferences set payment_push = true, payment_push_since = $2 where owner_id = $1", [OWNER, minutesAgo(now, 60)]);
    await db.query("insert into push_subscriptions(owner_id,endpoint_hash,subscription,created_at) values($1::uuid,$2,$3::jsonb,$4)", [OWNER, "c".repeat(64), JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/synthetic", keys: { p256dh: "p", auth: "a" } }), minutesAgo(now, 60)]);
    const store = createNotificationStore(settings);
    const ids = async () => (await db.query<{ id: string }>("select id::text from bank_messages where owner_id = $1 order by created_at", [OWNER])).rows.map((row) => row.id);
    await live(hubtelToMomo.in, minutesAgo(now, 2));
    const [first] = await ids();
    expect(await store.enqueuePayment(OWNER, first)).toBe(1);
    await live(hubtelToMomo.out, minutesAgo(now, 1));
    const [, second] = await ids();
    expect(await store.enqueuePayment(OWNER, second)).toBe(0);
  });

  it("words the question notification by the account the text came from", () => {
    expect(paymentPushBody({ amount: "1.00", currency: "GHS", direction: "in", ask: { account: "MoMo" } })).toBe("Where did the GH₵1.00 in your MoMo come from?");
    expect(paymentPushBody({ amount: "1.00", currency: "GHS", direction: "out", ask: { account: "Hubtel" } })).toBe("Where did the GH₵1.00 from your Hubtel go?");
  });

  it("logs a shop payment at once, asking what it was for", async () => {
    const now = new Date();
    await mentionsOn(now);
    await live("Payment made for GHS 20.00 to KOFI STORES Current Balance: GHS 380.00 Available Balance: GHS 380.00. Reference: lunch. Transaction ID: 52100000099. Fee charged: GHS 0.00", minutesAgo(now, 1));
    expect(await notices(now)).toEqual(["Logged GH₵20.00 to KOFI STORES. What was it for?"]);
    expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "20.00" }]);
  });

  it("joins a known route at once, with no proof in the texts, once a pair has taught it", async () => {
    await db.query("insert into transfer_routes(owner_id, from_source, to_source) values ($1, 'absa', 'momo')", [OWNER]);
    await live(absaToMomo.out, "2026-12-04T09:00:00Z");
    await live(absaToMomo.in, "2026-12-04T09:01:00Z");
    expect((await messages()).map((row) => row.kind)).toEqual(["transfer_own", "transfer_own"]);
  });

  it("learns the route from a pair the texts proved", async () => {
    await live(hubtelToMomo.out, "2026-12-04T09:00:00Z");
    await live(hubtelToMomo.in, "2026-12-04T09:01:00Z");
    expect((await db.query("select from_source, to_source, known from transfer_routes where owner_id = $1", [OWNER])).rows).toEqual([{ from_source: "hubtel", to_source: "momo", known: true }]);
  });
});

describe("replaying real wordings in every arrival order", () => {
  const shop = "Payment made for GHS 20.00 to KOFI STORES Current Balance: GHS 380.00 Available Balance: GHS 380.00. Reference: lunch. Transaction ID: 52100000099. Fee charged: GHS 0.00";
  const orders = <T,>(items: T[]): T[][] => items.length <= 1 ? [items] : items.flatMap((item, index) => orders([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));
  const cases = [
    { name: "Hubtel to MoMo with a fee", texts: { out: hubtelToMomo.out, in: hubtelToMomo.in }, ends: [{ type: "expense", category: "Fees", amount: "1.00" }, { type: "expense", category: "Money out", amount: "20.00" }] },
    { name: "Absa to MoMo with nothing named", texts: { out: "GHS 100.00 has been debited to your account ending 1234 as of 04 Dec 2026 09:00. Your available balance is 1,900.00", in: "Payment received for GHS 100.00 from Credit.Inv Current Balance: GHS 500.00 . Available Balance: GHS 500.00. Reference: . Transaction ID: 52100000071." }, ends: [{ type: "expense", category: "Money out", amount: "20.00" }] },
  ];
  for (const { name, texts, ends } of cases) {
    it(`${name}: every order, with one text delivered twice, ends the same`, async () => {
      const at = { out: "2026-12-04T09:00:00Z", in: "2026-12-04T09:01:00Z", shop: "2026-12-04T09:02:00Z" } as const;
      const all = { ...texts, shop };
      for (const order of orders(["out", "in", "shop"] as const)) {
        await db.exec("truncate public.bank_messages, public.transactions, public.transfer_routes, public.messages, public.bank_notice_receipts cascade");
        for (const key of [...order, order[0]]) await live(all[key], at[key]);
        await midnight();
        expect({ order, counted: await counted() }).toEqual({ order, counted: ends });
        expect((await messages()).filter((row) => row.kind === "transfer_own")).toHaveLength(2);
      }
    });
  }
});

describe("a second move along the same route the same day", () => {
  const momo = (balance: string, id: string) => `Payment received for GHS 1.00 from Credit.Inv Current Balance: GHS ${balance} . Available Balance: GHS ${balance}. Reference: other. Transaction ID: ${id}. TRANSACTION FEE: 0.00`;
  const hubtel = (balance: string) => `GHS 1.00 was withdrawn from your Hubtel wallet. Available balance is now GHS ${balance}.`;

  it("joins the new texts at once, without waiting for the hold", async () => {
    const now = Date.now();
    await live(momo("67.92", "95448152230"), new Date(now - 7 * 3_600_000).toISOString());
    await live(hubtel("6,731.65"), new Date(now - 7 * 3_600_000 + 40_000).toISOString());
    expect((await messages()).map((row) => row.kind)).toEqual(["transfer_own", "transfer_own"]);

    await live(momo("68.92", "95476227025"), new Date(now - 60_000).toISOString());
    await live(hubtel("6,730.65"), new Date(now - 30_000).toISOString());
    const rows = (await db.query<{ kind: string; held: boolean }>("select kind, held_until is not null as held from bank_messages where owner_id = $1 order by occurred_at", [OWNER])).rows;
    expect(rows).toEqual(Array(4).fill({ kind: "transfer_own", held: false }));
    expect(await counted()).toEqual([]);
  });
});

describe("a payee's own confirmation, and the bank's text for the same payment", () => {
  const mtn = (id = "17900000000099") => `MTN payment accepted. Cust Ref 233240000999 Amt GHS 10.0 Trans ID ${id} Reference 17500000000088 7125`;
  const absa = (stated: string) => `GHS 10.00 has been debited to your account ending 1234 as of ${stated}. Your available balance is 1,990.00`;
  const entries = async () => (await db.query<{ type: string; category: string; amount: string; description: string; payment_method: string }>(
    "select type, category, amount::text, description, payment_method from transactions where owner_id = $1 and status = 'active' order by created_at", [OWNER])).rows;
  const ids = async () => (await db.query<{ id: string }>("select id::text from bank_messages where owner_id = $1 order by occurred_at, created_at", [OWNER])).rows.map((row) => row.id);
  const question = async (id: string) => (await transferQuestionFor(createSupabaseBankStore(settings), OWNER, id, "Africa/Accra"))?.text ?? null;
  const absaId = async () => (await db.query<{ id: string }>("select id::text from bank_messages where owner_id = $1 and source = 'absa'", [OWNER])).rows[0].id;

  it("leaves the phone with the phone number masked, and logs one expense to MTN at once, account not yet known", async () => {
    expect(phoneSends(mtn())).toBe("MTN payment accepted. Cust Ref ****0999 Amt GHS 10.0 Trans ID 17900000000099 Reference ****0088 7125");
    expect(await live(mtn(), "2026-12-06T22:54:00Z")).toMatchObject({ found: 1, duplicates: 0 });
    expect(await messages()).toEqual([expect.objectContaining({ direction: "out", amount: "10.00", counterparty: "MTN", status: "needs_label" })]);
    const once = [{ type: "expense", category: "Money out", amount: "10.00", description: "Payment to Mtn", payment_method: "Account not known yet" }];
    expect(await entries()).toEqual(once);
    await midnight();
    expect(await entries()).toEqual(once);
    expect((await db.query("select 1 from bank_messages where held_until is not null")).rows).toEqual([]);
    expect(hooks.readUnknown).not.toHaveBeenCalled();
  });

  it("counts the same confirmation once when it arrives twice", async () => {
    await live(mtn(), "2026-12-06T22:54:00Z");
    expect(await live(mtn(), "2026-12-06T22:58:00Z")).toMatchObject({ found: 1, duplicates: 1 });
    await midnight();
    expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "10.00" }]);
  });

  it.each([["a minute later", "2026-12-06T22:55:00Z"], ["26 hours later", "2026-12-08T00:54:00Z"]])("joins Absa's debit that arrives %s, which fills in the account", async (_label, arrives) => {
    await live(mtn(), "2026-12-06T22:54:00Z");
    await live(absa("06 Dec 2026 22:54"), arrives);
    await midnight();
    expect(await entries()).toEqual([{ type: "expense", category: "Money out", amount: "10.00", description: "Payment to Mtn", payment_method: "Absa" }]);
    expect(await question(await absaId())).toBeNull();
  });

  it.each([["while Absa's text still waits", false], ["after Absa's text was logged at midnight", true]])("joins the confirmation that comes after Absa's debit, %s", async (_label, logged) => {
    await live(absa("06 Dec 2026 22:54"), "2026-12-06T22:54:20Z");
    if (logged) await midnight();
    await live(mtn(), "2026-12-06T22:55:00Z");
    await midnight();
    expect(await entries()).toEqual([{ type: "expense", category: "Money out", amount: "10.00", description: "Payment to Mtn", payment_method: "Absa" }]);
    const [debit, confirmation] = await ids();
    expect(await question(confirmation)).toBeNull();
    expect(await question(debit)).toBeNull();
  });

  it.each([["MTN's text first", false], ["Absa's text first", true]])("shows one card in Chat for the joined payment: %s", async (_label, absaFirst) => {
    const now = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000);
    const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const stated = `${String(now.getUTCDate()).padStart(2, "0")} ${months[now.getUTCMonth()]} ${now.getUTCFullYear()} ${String(now.getUTCHours()).padStart(2, "0")}:${String(now.getUTCMinutes()).padStart(2, "0")}`;
    await db.query("insert into notification_preferences(owner_id,payment_mentions,payment_mentions_since,outgoing_mentions,outgoing_mentions_since) values($1,true,$2,true,$2)", [OWNER, at(-60)]);
    const sends = absaFirst ? [[absa(stated), at(0)], [mtn(), at(1)]] : [[mtn(), at(0)], [absa(stated), at(1)]];
    for (const [text, when] of sends) { await live(text, when); await waitOut(); await recoverPaymentActivityMentions(settings, OWNER, new Date()); }
    await midnight();
    const cards = (await db.query<{ body: string }>("select body from messages where owner_id = $1 order by created_at", [OWNER])).rows.map((row) => row.body);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toContain("GH₵10.00");
    expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "10.00" }]);
  });

  it("asks rather than joins when two confirmations could be Absa's debit", async () => {
    await live(mtn("17900000000097"), "2026-12-06T22:52:00Z");
    await live(mtn("17900000000096"), "2026-12-06T22:53:00Z");
    await live(absa("06 Dec 2026 22:54"), "2026-12-06T22:55:00Z");
    await midnight();
    expect(await counted()).toEqual(Array(3).fill({ type: "expense", category: "Money out", amount: "10.00" }));
    expect(await question(await absaId())).toBe("Is this one of these earlier payments?");
  });

  it("never joins a debit Absa says happened hours away, and asks as it does today", async () => {
    await live(mtn(), "2026-12-06T22:54:00Z");
    await live(absa("07 Dec 2026 01:54"), "2026-12-07T01:55:00Z");
    await midnight();
    expect(await counted()).toEqual(Array(2).fill({ type: "expense", category: "Money out", amount: "10.00" }));
    expect(await question(await absaId())).toMatch(/^Is this the same payment as the GH₵10\.00 to MTN yesterday at 10:54 pm\?$/);
  });

  it("reads a payee's \"payment received\" as money in", async () => {
    await live("SAMPLE SHOP payment received. Amt GHS 20.00 Trans ID 17900000000098", "2026-12-06T22:54:00Z");
    await midnight();
    expect(await counted()).toEqual([{ type: "income", category: "Money in", amount: "20.00" }]);
  });

  it("keeps texts that only look like payments on the phone", () => {
    for (const text of ["I still owe you the GHS 50 balance", "Your verification code is 482913. Your GHS 20.00 balance top-up will follow.", "Kofi your payment accepted, see you at 7"]) expect(phoneSends(text)).toBeNull();
  });
});

describe("airtime or data bought through Hubtel", () => {
  const receipt = (product = "Airtime", amount = "1.00") => `You have received GHS ${amount} ${product} purchased at MTN via https://hubtel.com/app`;
  const withdrawal = (amount = "1.00") => `GHS ${amount} was withdrawn from your Hubtel wallet. Available balance is now GHS 6,719.65.`;
  const entries = async () => (await db.query<{ category: string; amount: string; description: string; payment_method: string }>(
    "select category, amount::text, description, payment_method from transactions where owner_id = $1 and status = 'active' order by created_at", [OWNER])).rows;

  it.each([["the receipt first", true], ["Hubtel's withdrawal first", false]])("logs one payment to MTN, paid from Hubtel, never asking the model: %s", async (_label, receiptFirst) => {
    const texts = receiptFirst ? [receipt(), withdrawal()] : [withdrawal(), receipt()];
    await live(texts[0], "2026-12-07T02:50:05Z");
    await live(texts[1], "2026-12-07T02:50:34Z");
    await midnight();
    expect(await entries()).toEqual([{ category: "Money out", amount: "1.00", description: "Payment to Mtn", payment_method: "Hubtel" }]);
    expect(hooks.readUnknown).not.toHaveBeenCalled();
  });

  it("reads a data receipt the same way, as money out", async () => {
    await live(receipt("Data Bundle", "1.22"), "2026-12-07T02:59:00Z");
    expect(await messages()).toEqual([expect.objectContaining({ source: "other", direction: "out", amount: "1.22", counterparty: "MTN" })]);
    await midnight();
    expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "1.22" }]);
  });

  it("never joins a Hubtel withdrawal of a different amount", async () => {
    await live(receipt(), "2026-12-07T02:50:05Z");
    await live(withdrawal("5.00"), "2026-12-07T02:50:34Z");
    await midnight();
    expect(await counted()).toEqual([{ type: "expense", category: "Money out", amount: "1.00" }, { type: "expense", category: "Money out", amount: "5.00" }]);
  });
});

describe("What was this? on a payment logged from a text", () => {
  beforeEach(() => hooks.requireOwner.mockResolvedValue({ settings: { supabase: settings }, profile: profile(), store: createSupabaseFinanceStore(settings) }));
  type Ref = { transactionId: string } | { bankMessageId: string };
  const ask = async (ref: Ref) => {
    const { ok, reason } = await (await readReason(new Request(`https://alfred.test/api/bank/reason?${new URLSearchParams(ref)}`))).json();
    return { ok, reason };
  };
  const change = (ref: Ref, choice: string) => changeReason(new Request("https://alfred.test/api/bank/reason", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...ref, choice }) }));
  const TO_AKUA = "Payment made for GHS 30.00 to AKUA SAMPLE Current Balance: GHS 70.00 Available Balance: GHS 70.00. Reference: . Transaction ID: 52100000991. Fee charged: GHS0.30";
  async function logged() {
    return (await db.query<{ id: string; transaction_id: string | null }>("select id::text, transaction_id::text from bank_messages where owner_id = $1", [OWNER])).rows[0];
  }

  it("files a text still waiting for a reason straight from its card, once", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    const text = await logged();
    expect(text.transaction_id).not.toBeNull();
    expect(await ask({ transactionId: text.transaction_id! })).toEqual({ ok: true, reason: { direction: "out", current: null } });
    expect(await ask({ bankMessageId: text.id })).toEqual({ ok: true, reason: { direction: "out", current: null } });
    expect((await change({ bankMessageId: text.id }, "Food")).status).toBe(200);
    expect((await counted()).map((row) => [row.category, row.amount]).sort()).toEqual([["Fees", "0.30"], ["Food", "30.00"]]);
    expect(await midnight()).toBe(0);
    expect((await ask({ bankMessageId: text.id })).reason).toEqual({ direction: "out", current: "Food" });
  });

  it("files a held bank text from its card and stops holding it", async () => {
    await live("GHS 1,000.00 has been credited to your account ending 1234 as of 04 Dec 2026 09:00. Your available balance is 2,000.00", "2026-12-04T09:00:00Z");
    const text = (await db.query<{ id: string; held: boolean }>("select id::text, held_until is not null as held from bank_messages where owner_id = $1", [OWNER])).rows[0];
    expect(text.held).toBe(true);
    expect((await change({ bankMessageId: text.id }, "Salary")).status).toBe(200);
    expect((await db.query<{ held: boolean; status: string }>("select held_until is not null as held, status from bank_messages where id = $1::uuid", [text.id])).rows[0]).toEqual({ held: false, status: "recorded" });
    expect(await counted()).toEqual([{ type: "income", category: "Salary", amount: "1000.00" }]);
  });

  it("marks a text still waiting as Between my accounts from its card", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    const text = await logged();
    expect((await change({ bankMessageId: text.id }, "Between my accounts")).status).toBe(200);
    expect(await counted()).toEqual([{ type: "expense", category: "Fees", amount: "0.30" }]);
    expect((await messages()).map(({ kind, status }) => ({ kind, status }))).toEqual([{ kind: "transfer_own", status: "transfer" }]);
  });

  it("turns a logged text into Between my accounts and back into spending, keeping the fee and remembering nothing", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    expect(await midnight()).toBe(1);
    const text = await logged();
    expect(await ask({ transactionId: text.transaction_id! })).toEqual({ ok: true, reason: { direction: "out", current: null } });

    expect((await change({ transactionId: text.transaction_id! }, "Between my accounts")).status).toBe(200);
    expect(await counted()).toEqual([{ type: "expense", category: "Fees", amount: "0.30" }]);
    expect((await messages()).map(({ kind, status }) => ({ kind, status }))).toEqual([{ kind: "transfer_own", status: "transfer" }]);
    expect(await ask({ bankMessageId: text.id })).toEqual({ ok: true, reason: { direction: "out", current: "Between my accounts" } });

    expect((await change({ bankMessageId: text.id }, "Food")).status).toBe(200);
    expect(await counted()).toEqual([{ type: "expense", category: "Fees", amount: "0.30" }, { type: "expense", category: "Food", amount: "30.00" }]);
    expect((await messages()).map(({ kind, status }) => ({ kind, status }))).toEqual([{ kind: "payment", status: "recorded" }]);
    expect(await ask({ bankMessageId: text.id })).toEqual({ ok: true, reason: { direction: "out", current: "Food" } });
    expect(await count("payee_rules")).toBe(0);
  });

  it("moves a logged entry to another category in place, with no second entry", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    await midnight();
    const { transaction_id: entry } = await logged();
    expect((await change({ transactionId: entry! }, "Transport")).status).toBe(200);
    expect((await change({ transactionId: entry! }, "Food")).status).toBe(200);
    expect((await logged()).transaction_id).toBe(entry);
    expect((await db.query("select category, status from transactions where owner_id = $1 and category <> 'Fees'", [OWNER])).rows).toEqual([{ category: "Food", status: "active" }]);
    expect(await count("payee_rules")).toBe(0);
  });

  it("changes nothing on a second tap for what it already is, and says so", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    await midnight();
    const text = await logged();
    expect((await change({ bankMessageId: text.id }, "Between my accounts")).status).toBe(200);
    const before = { counted: await counted(), messages: await messages() };
    const again = await change({ bankMessageId: text.id }, "Between my accounts");
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ ok: false, text: "It's already Between my accounts." });
    expect({ counted: await counted(), messages: await messages() }).toEqual(before);
  });

  it("takes a paired transfer apart: the changed side counts as income and the other side is logged and asks for its reason again", async () => {
    const now = new Date();
    await db.query("insert into notification_preferences(owner_id,payment_mentions,payment_mentions_since,outgoing_mentions,outgoing_mentions_since) values($1,true,$2,true,$2)", [OWNER, new Date(now.getTime() - 3_600_000).toISOString()]);
    await live(hubtelToMomo.out, new Date(now.getTime() - 120_000).toISOString());
    await live(hubtelToMomo.in, new Date(now.getTime() - 60_000).toISOString());
    await recoverPaymentActivityMentions(settings, OWNER, now);
    expect(await count("messages")).toBe(1);
    const sides = (await db.query<{ id: string; direction: string }>("select id::text, direction from bank_messages where owner_id = $1 and kind = 'transfer_own'", [OWNER])).rows;
    const incoming = sides.find((side) => side.direction === "in")!, outgoing = sides.find((side) => side.direction === "out")!;
    expect(await ask({ bankMessageId: incoming.id })).toEqual({ ok: true, reason: { direction: "in", current: "Between my accounts" } });

    expect((await change({ bankMessageId: incoming.id }, "Gift")).status).toBe(200);
    expect(await counted()).toEqual([{ type: "expense", category: "Fees", amount: "1.00" }, { type: "expense", category: "Money out", amount: "101.00" }, { type: "income", category: "Gift", amount: "100.00" }]);
    const states = (await db.query<{ id: string; kind: string; status: string }>("select id::text, kind, status from bank_messages where owner_id = $1", [OWNER])).rows;
    expect(states).toEqual(expect.arrayContaining([{ id: incoming.id, kind: "payment", status: "recorded" }, { id: outgoing.id, kind: "payment", status: "needs_label" }]));
    expect((await db.query("select from_source, to_source, known from transfer_routes where owner_id = $1", [OWNER])).rows).toEqual([{ from_source: "hubtel", to_source: "momo", known: false }]);
    const cards = (await db.query<{ bank_id: string; meta: { moved?: unknown; paymentNotice: { bankMessageId: string; requiresPurpose: boolean } } }>(
      "select r.bank_message_id::text as bank_id, m.meta from bank_notice_receipts r join messages m on m.id = r.message_id where r.owner_id = $1", [OWNER])).rows;
    expect(cards.map((card) => [card.bank_id, card.meta.paymentNotice.bankMessageId, card.meta.paymentNotice.requiresPurpose, card.meta.moved ?? null]).sort())
      .toEqual([[incoming.id, incoming.id, false, null], [outgoing.id, outgoing.id, true, null]].sort());
    expect(await count("messages")).toBe(2);
    expect((await change({ bankMessageId: incoming.id }, "Gift")).status).toBe(409);
    expect(await counted()).toEqual([{ type: "expense", category: "Fees", amount: "1.00" }, { type: "expense", category: "Money out", amount: "101.00" }, { type: "income", category: "Gift", amount: "100.00" }]);
  });

  it("takes apart a transfer paired from Mac texts too", async () => {
    const now = new Date();
    await live(hubtelToMomo.out, new Date(now.getTime() - 120_000).toISOString());
    await live(hubtelToMomo.in, new Date(now.getTime() - 60_000).toISOString());
    await db.query("update bank_messages set channel = 'mac' where owner_id = $1", [OWNER]);
    const sides = (await db.query<{ id: string; direction: string }>("select id::text, direction from bank_messages where owner_id = $1 and kind = 'transfer_own'", [OWNER])).rows;
    const incoming = sides.find((side) => side.direction === "in")!, outgoing = sides.find((side) => side.direction === "out")!;
    expect((await change({ bankMessageId: incoming.id }, "Gift")).status).toBe(200);
    const states = (await db.query<{ id: string; kind: string; status: string }>("select id::text, kind, status from bank_messages where owner_id = $1", [OWNER])).rows;
    expect(states).toEqual(expect.arrayContaining([{ id: incoming.id, kind: "payment", status: "recorded" }, { id: outgoing.id, kind: "payment", status: "needs_label" }]));
  });

  it("isn't offered for a payment typed in by hand", async () => {
    const typed = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    await createSupabaseFinanceStore(settings).appendTransaction({ transactionId: typed, createdAt: "2026-12-04T09:00:00Z", transactionDate: "2026-12-04", userId: OWNER, type: "income", amount: "500.00", currency: "GHS", category: "Other", description: "From my bank", paymentMethod: "", notes: "", status: "active", updatedAt: "2026-12-04T09:00:00Z", sourceUpdateId: "web:typed" });
    expect(await ask({ transactionId: typed })).toEqual({ ok: true, reason: null });
    expect((await change({ transactionId: typed }, "Between my accounts")).status).toBe(409);
    expect(await counted()).toEqual([{ type: "income", category: "Other", amount: "500.00" }]);
  });
});

describe("a payment logged from a text and then changed somewhere else", () => {
  beforeEach(() => hooks.requireOwner.mockResolvedValue({ settings: { supabase: settings }, profile: profile(), store: createSupabaseFinanceStore(settings) }));
  const TO_AKUA = "Payment made for GHS 30.00 to AKUA SAMPLE Current Balance: GHS 70.00 Available Balance: GHS 70.00. Reference: . Transaction ID: 52100000991. Fee charged: GHS0.00";
  const store = () => createSupabaseFinanceStore(settings);
  const text = async () => (await db.query<{ id: string; status: string; transaction_id: string }>("select id::text, status, transaction_id::text from bank_messages where owner_id = $1", [OWNER])).rows[0];
  const change = (bankMessageId: string, choice: string) => changeReason(new Request("https://alfred.test/api/bank/reason", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bankMessageId, choice }) }));
  const logged = [{ type: "expense", category: "Money out", amount: "30.00" }];

  it("stops asking once it's removed, stays removed past midnight, and asks again when it's put back", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    const { id, transaction_id } = await text();
    await store().updateTransaction(OWNER, transaction_id, { status: "deleted" });
    expect(await text()).toEqual({ id, status: "skipped", transaction_id });
    expect((await change(id, "Food")).status).toBe(409);
    expect(await midnight()).toBe(0);
    expect(await counted()).toEqual([]);
    await store().updateTransaction(OWNER, transaction_id, { status: "active" });
    expect(await text()).toEqual({ id, status: "needs_label", transaction_id });
    expect(await counted()).toEqual(logged);
  });

  it("counts a category picked in Activity as the answer", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    await store().updateTransaction(OWNER, (await text()).transaction_id, { category: "Food" });
    expect((await text()).status).toBe("recorded");
    expect(await midnight()).toBe(0);
    expect(await counted()).toEqual([{ type: "expense", category: "Food", amount: "30.00" }]);
  });

  it("keeps one entry when two answers land together", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    const { id, transaction_id } = await text();
    const statuses = (await Promise.all([change(id, "Food"), change(id, "Between my accounts"), change(id, "Food")])).map((response) => response.status);
    expect(statuses).toContain(200);
    expect((await db.query("select transaction_id::text from transactions where owner_id = $1", [OWNER])).rows).toEqual([{ transaction_id }]);
  });

  it("gives way within the minute to the same payment typed in by hand", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    expect(await logOvernightTexts(settings, profile())).toBe(0);
    await db.query("update bank_messages set created_at = now() where owner_id = $1", [OWNER]);
    const typed = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", at = new Date(Date.now() + 1_000).toISOString();
    await store().appendTransaction({ transactionId: typed, createdAt: at, transactionDate: "2026-12-04", userId: OWNER, type: "expense", amount: "30.00", currency: "GHS", category: "Food", description: "Lunch", paymentMethod: "", notes: "", status: "active", updatedAt: at, sourceUpdateId: "web-add:1" });
    expect(await logOvernightTexts(settings, profile())).toBe(1);
    expect(await counted()).toEqual([{ type: "expense", category: "Food", amount: "30.00" }]);
    expect(await text()).toMatchObject({ status: "matched", transaction_id: typed });
  });

  it("redraws its card in Chat when it was answered somewhere else", async () => {
    const now = new Date();
    await db.query("insert into notification_preferences(owner_id,payment_mentions,payment_mentions_since,outgoing_mentions,outgoing_mentions_since) values($1,true,$2,true,$2)", [OWNER, new Date(now.getTime() - 3_600_000).toISOString()]);
    await live(TO_AKUA, new Date(now.getTime() - 60_000).toISOString());
    await recoverPaymentActivityMentions(settings, OWNER, now);
    const card = async () => (await db.query<{ body: string; meta: { ledgerChanged: boolean; receipts: { category: string }[]; paymentNotice: { requiresPurpose: boolean } } }>("select body, meta from messages where owner_id = $1", [OWNER])).rows[0];
    expect(await card()).toMatchObject({ body: "Logged GH₵30.00 to AKUA SAMPLE. What was it for?", meta: { ledgerChanged: true, receipts: [{ category: "Money out" }], paymentNotice: { requiresPurpose: true } } });
    expect(await settlePendingNotices(settings, OWNER)).toBe(0);
    await store().updateTransaction(OWNER, (await text()).transaction_id, { category: "Food" });
    expect(await settlePendingNotices(settings, OWNER)).toBe(1);
    expect(await card()).toMatchObject({ meta: { receipts: [{ category: "Food" }], paymentNotice: { requiresPurpose: false } } });
    expect(await settlePendingNotices(settings, OWNER)).toBe(0);
  });

  it("counts in the Accounts report as well as the ledger", async () => {
    await live(TO_AKUA, "2026-12-04T09:00:00Z");
    const state = await saved();
    expect(state.movements).toEqual([expect.objectContaining({ status: "review", category: "Money out" })]);
    expect(accountingReportRows(state)).toEqual([expect.objectContaining({ type: "expense", minor: 3000, category: "Money out" })]);
    expect(await store().listReportTransactions!(OWNER)).toEqual([expect.objectContaining({ amount: "30.00", category: "Money out" })]);
  });
});

describe("Always and Put it back on a payment's card", () => {
  const OTHER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const signIn = (profileId: string) => hooks.requireOwner.mockResolvedValue({ settings: { supabase: settings }, profile: { ...profile(), profileId }, store: createSupabaseFinanceStore(settings) });
  beforeEach(async () => { await db.query("insert into auth.users(id) values($1)", [OTHER]); signIn(OWNER); });
  const TO_SHOP = (id: string) => `Payment made for GHS 30.00 to CHOP BAR Current Balance: GHS 70.00 Available Balance: GHS 70.00. Reference: . Transaction ID: ${id}. Fee charged: GHS0.00`;
  const send = (handler: (request: Request) => Promise<Response>, body: object) => handler(new Request("https://alfred.test/api/bank/reason", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  const texts = async () => (await db.query<{ id: string; transaction_id: string; status: string }>("select id::text, transaction_id::text, status from bank_messages where owner_id = $1 order by occurred_at", [OWNER])).rows;
  const actions = async (id: string) => (await cardActions(settings, profile(), [id])).get(id);
  const rules = async () => (await db.query("select payee_key, category from payee_rules")).rows;

  it("remembers the category for the payee, then forgets it, and re-files nothing already there", async () => {
    await live(TO_SHOP("52100000993"), "2026-12-04T08:00:00Z");
    await live(TO_SHOP("52100000994"), "2026-12-04T09:00:00Z");
    const [{ id }, waiting] = await texts();
    expect(await actions(id)).toEqual({});
    expect((await send(setAlways, { bankMessageId: id, on: true })).status).toBe(409);
    expect((await send(changeReason, { bankMessageId: id, choice: "Food" })).status).toBe(200);
    expect(await actions(id)).toEqual({ always: { payee: "Chop Bar", on: false } });

    signIn(OTHER);
    expect((await send(setAlways, { bankMessageId: id, on: true })).status).toBe(409);
    expect(await rules()).toEqual([]);
    signIn(OWNER);

    const on = await send(setAlways, { bankMessageId: id, on: true });
    expect(await on.json()).toEqual({ ok: true });
    expect(await rules()).toEqual([{ payee_key: "chop bar", category: "Food" }]);
    expect(await actions(id)).toEqual({ always: { payee: "Chop Bar", on: true } });
    expect((await texts())[1]).toEqual(waiting);
    expect(await counted()).toEqual([{ type: "expense", category: "Food", amount: "30.00" }, { type: "expense", category: "Money out", amount: "30.00" }]);

    expect(await (await send(setAlways, { bankMessageId: id, on: false })).json()).toEqual({ ok: true });
    expect(await rules()).toEqual([]);
    expect(await actions(id)).toEqual({ always: { payee: "Chop Bar", on: false } });
  });

  it("tells the payment page which text it came from, only to its owner", async () => {
    await live(`${TO_SHOP("52100000993")} Call 0241234567`, "2026-12-04T08:00:00Z");
    const [{ id, transaction_id }] = await texts();
    await send(changeReason, { bankMessageId: id, choice: "Food" });
    const story = async (ref: Record<string, string>) => (await readReason(new Request(`https://alfred.test/api/bank/reason?${new URLSearchParams(ref)}`))).json();
    const told = { ok: true, reason: { direction: "out", current: "Food" }, bankMessageId: id, always: { payee: "Chop Bar", on: false }, source: { label: "MoMo", text: expect.stringMatching(/^Payment made for GHS 30\.00 to CHOP BAR .*Call \*\*\*\*4567$/) } };
    expect(await story({ transactionId: transaction_id })).toEqual(told);
    expect(await story({ bankMessageId: id })).toEqual(told);
    signIn(OTHER);
    expect(await story({ bankMessageId: id })).toEqual({ ok: true, reason: null, bankMessageId: null, always: null, source: null });
  });

  it("puts the same removed payment back once, however often it's asked, and only for its owner", async () => {
    await live(TO_SHOP("52100000993"), "2026-12-04T08:00:00Z");
    const [text] = await texts();
    expect((await send(restore, { bankMessageId: text.id })).status).toBe(200);
    expect(await texts()).toEqual([text]);
    await createSupabaseFinanceStore(settings).updateTransaction(OWNER, text.transaction_id, { status: "deleted" });
    expect(await actions(text.id)).toEqual({ restorable: true });

    signIn(OTHER);
    expect((await send(restore, { bankMessageId: text.id })).status).toBe(409);
    expect(await counted()).toEqual([]);
    signIn(OWNER);

    for (let again = 0; again < 2; again += 1) expect(await (await send(restore, { bankMessageId: text.id })).json()).toEqual({ ok: true });
    expect(await texts()).toEqual([text]);
    expect((await db.query("select transaction_id::text, status from transactions where owner_id = $1", [OWNER])).rows).toEqual([{ transaction_id: text.transaction_id, status: "active" }]);
    expect(await actions(text.id)).toEqual({});
  });

  it("refuses to put back a payment that became the person's own money", async () => {
    await live(TO_SHOP("52100000993"), "2026-12-04T08:00:00Z");
    const [{ id }] = await texts();
    expect((await send(changeReason, { bankMessageId: id, choice: "Between my accounts" })).status).toBe(200);
    expect(await actions(id)).toEqual({});
    expect((await send(restore, { bankMessageId: id })).status).toBe(409);
    expect(await counted()).toEqual([]);
  });
});
