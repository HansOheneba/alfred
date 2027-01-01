import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), owner: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query, withBankIngestTransaction: vi.fn() }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/lib/web/api", async (original) => ({ ...(await original<typeof import("@/lib/web/api")>()), requireOwner: mocks.owner }));
const log = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
vi.mock("@/lib/accounts/supabase-messages", () => ({
  createSupabaseMessageLog: () => ({
    listByClientId: async (_owner: string, clientId: string) => log.rows.filter((row) => row.clientId === clientId),
    append: async (message: Record<string, unknown>) => { const row = { id: `m${log.rows.length}`, createdAt: "", ...message }; log.rows.push(row); return row; },
  }),
}));

import { POST as sendPhoto } from "@/app/api/chat/image/route";
import { MemoryMessageLog } from "@/lib/accounts/messages";
import { turnPass } from "@/lib/ai/daily-turns";
import { chatCompletion } from "@/lib/ai/model";
import { createVoice } from "@/lib/ai/voice";
import { modelMeter } from "@/lib/backoffice/model-calls";
import { createUnknownTextReader } from "@/lib/bank/read-unknown";
import type { SupabaseSettings } from "@/lib/config";
import { readDailyTurnLimits } from "@/lib/env";
import { DailyLimitError } from "@/lib/errors";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";
import { createStudioDeps, handleProfileTurn } from "@/lib/studio/handle";
import { BUSY_DAY_TEXT, DAILY_LIMIT_TEXT } from "@/lib/telegram/messages";
import { profile } from "./helpers";

const db = new PGlite();
const settings = {} as SupabaseSettings;
const ai = { apiKey: "sk-test-key", model: "claude-haiku-5-5", strongModel: "claude-sonnet-5-5" };
const NOW = new Date("2026-12-29T10:00:00Z");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AMA = id(1);
const claude = vi.fn(async () => Response.json({ id: "msg", type: "message", role: "assistant", model: ai.model, content: [{ type: "text", text: '{"type":"help"}' }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));

const join = (owner: string, joined: string, timezone = "Africa/Accra") =>
  db.query("insert into public.profiles (id, timezone, created_at) values ($1, $2, $3)", [owner, timezone, joined]);
const take = (owner: string, now = NOW) => turnPass(settings, () => now)(owner);

beforeAll(async () => {
  await db.exec(`create schema auth; create table auth.users (id uuid primary key, email text);
    create table public.waitlist (email text primary key, invited_at timestamptz);
    create table public.profiles (id uuid primary key, timezone text not null, created_at timestamptz not null);
    create table public.api_rate_limits (bucket text primary key, window_start timestamptz not null, hits integer not null, updated_at timestamptz not null default now());
    create table public.model_calls (owner_id uuid, purpose text, model text, input_tokens int, output_tokens int, cache_write_tokens int, cache_read_tokens int, latency_ms int, outcome text);`);
});
afterAll(() => db.close());

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  log.rows.length = 0;
  vi.stubGlobal("fetch", claude);
  mocks.query.mockImplementation(async (_s: unknown, sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows);
  await db.exec("truncate auth.users, public.waitlist, public.profiles, public.api_rate_limits, public.model_calls");
  vi.stubEnv("ALFRED_DAILY_TURNS", "2");
  await join(AMA, "2026-01-01T00:00:00Z");
});

describe("one person's day", () => {
  it("stops after the day's turns, and starts again the next day", async () => {
    await take(AMA);
    await take(AMA);
    await expect(take(AMA)).rejects.toMatchObject({ reached: "person" });
    await expect(take(AMA, new Date("2026-12-29T23:59:00Z"))).rejects.toBeInstanceOf(DailyLimitError);
    await expect(take(AMA, new Date("2026-12-30T00:01:00Z"))).resolves.toBeUndefined();
  });

  it("doesn't start again when they change their timezone", async () => {
    await take(AMA);
    await take(AMA);
    await db.query("update public.profiles set timezone = 'Pacific/Kiritimati' where id = $1", [AMA]);
    await expect(take(AMA)).rejects.toMatchObject({ reached: "person" });
  });

  it("counts one turn however many times Claude is asked during it", async () => {
    const pass = turnPass(settings, () => NOW);
    await Promise.all([pass(AMA), pass(AMA), pass(AMA)]);
    expect((await db.query("select hits from public.api_rate_limits")).rows).toEqual([{ hits: 1 }, { hits: 1 }]);
  });

  it("lets only the day's turns through when messages arrive at once on several servers", async () => {
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => take(AMA)));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
  });

  it("uses the standard limits when the settings are missing or unreadable", () => {
    vi.stubEnv("ALFRED_DAILY_TURNS", "lots");
    vi.stubEnv("ALFRED_NEW_ACCOUNTS_DAILY_TURNS", "");
    expect(readDailyTurnLimits()).toEqual({ perPerson: 100, newAccounts: 300, everyone: 1000 });
  });
});

describe("many new accounts together", () => {
  it("share one ceiling, which people who joined over 30 days ago never touch", async () => {
    vi.stubEnv("ALFRED_NEW_ACCOUNTS_DAILY_TURNS", "3");
    for (let n = 10; n < 14; n++) await join(id(n), "2026-12-28T00:00:00Z");
    for (let n = 10; n < 13; n++) await take(id(n));
    await expect(take(id(13))).rejects.toMatchObject({ reached: "new-accounts" });
    await expect(take(AMA)).resolves.toBeUndefined();
    await expect(take(id(13), new Date("2026-12-30T08:00:00Z"))).resolves.toBeUndefined();
  });
});

describe("strangers", () => {
  it("can't use up the turns of someone who was invited", async () => {
    vi.stubEnv("ALFRED_NEW_ACCOUNTS_DAILY_TURNS", "0");
    await join(id(20), "2026-12-28T00:00:00Z");
    await db.query("insert into auth.users (id, email) values ($1, 'Ama.Mensah@example.com')", [id(20)]);
    await db.query("insert into public.waitlist (email, invited_at) values ('ama.mensah@example.com', now())");
    await expect(take(id(20))).resolves.toBeUndefined();
    await join(id(21), "2026-12-28T00:00:00Z");
    await expect(take(id(21))).rejects.toMatchObject({ reached: "new-accounts" });
  });

  it("can't go past everyone's ceiling by waiting until their accounts are old", async () => {
    vi.stubEnv("ALFRED_ALL_DAILY_TURNS", "3");
    for (let n = 30; n < 34; n++) await join(id(n), "2026-01-01T00:00:00Z");
    for (let n = 30; n < 33; n++) await take(id(n));
    await expect(take(id(33))).rejects.toMatchObject({ reached: "everyone" });
  });
});

describe("at the limit, nothing is sent to Claude", () => {
  beforeEach(() => vi.stubEnv("ALFRED_DAILY_TURNS", "0"));

  it("for any metered call, a bank text or a reply's wording", async () => {
    await expect(chatCompletion(ai, [{ role: "user", content: "hi" }], { meter: modelMeter(settings, AMA, "chat") }, claude as unknown as typeof fetch)).rejects.toBeInstanceOf(DailyLimitError);
    await expect(createUnknownTextReader(ai, claude as unknown as typeof fetch, settings)("Ecobank: GHS 50.00 debited", { sender: "Ecobank", now: NOW, ownerId: AMA })).rejects.toBeInstanceOf(DailyLimitError);
    await expect(createVoice(ai, claude as unknown as typeof fetch, settings)({ draft: "Saved.", userText: "hi", intent: "chat", profile: { ...profile(), profileId: AMA }, channel: "web" })).rejects.toBeInstanceOf(DailyLimitError);
    expect(claude).not.toHaveBeenCalled();
  });

  const say = async (text: string) => {
    const base = createStudioDeps({ ai, google: null, supabase: settings, authorizedUserIds: [], timezone: "Africa/Accra", currency: "GHS", confirmTransactions: "auto" });
    const messages = new MemoryMessageLog();
    const deps = { settings: base.settings, interpret: base.interpret, voice: base.voice, store: new MemoryFinanceStore(), messages, now: () => NOW, createId: () => id(90), createActionId: () => "actionid1234" };
    return handleProfileTurn({ ...profile(), profileId: AMA }, { text, clientId: "client-turn-01" }, deps);
  };

  it("a chat message gets a plain answer that stays in the thread", async () => {
    const result = await say("How should I plan for next month?");
    expect(result.text).toBe(DAILY_LIMIT_TEXT);
    expect(result.messages?.map((message) => [message.role, message.body])).toEqual([["user", "How should I plan for next month?"], ["assistant", DAILY_LIMIT_TEXT]]);
    expect(claude).not.toHaveBeenCalled();
  });

  it("a quick log still saves, as that answer promises", async () => {
    expect((await say("lunch 25")).text).toMatch(/25\.00/);
    expect(claude).not.toHaveBeenCalled();
  });

  it("a new account past the shared ceiling is told to come back tomorrow", async () => {
    vi.stubEnv("ALFRED_DAILY_TURNS", "5");
    vi.stubEnv("ALFRED_NEW_ACCOUNTS_DAILY_TURNS", "0");
    await db.exec("update public.profiles set created_at = now()");
    expect((await say("How should I plan for next month?")).text).toBe(BUSY_DAY_TEXT);
  });

  it("a photo keeps its bubble and gets the same answer", async () => {
    mocks.owner.mockResolvedValue({ profile: { ...profile(), profileId: AMA }, settings: { supabase: settings, ai, google: null } });
    const form = new FormData();
    form.set("clientId", id(80));
    form.set("image", new Blob([new Uint8Array(8)], { type: "image/jpeg" }));
    const response = await sendPhoto(new Request("https://fictional.invalid/api/chat/image", { method: "POST", body: form }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, text: DAILY_LIMIT_TEXT, messages: [{ role: "user" }, { role: "assistant", text: DAILY_LIMIT_TEXT }] });
    expect(claude).not.toHaveBeenCalled();
  });
});

describe("a photo", () => {
  it("counts once, though Claude reads it and then answers it", async () => {
    vi.stubEnv("ALFRED_DAILY_TURNS", "1");
    const pass = turnPass(settings, () => NOW);
    const ask = (purpose: "screenshot" | "chat") => chatCompletion(ai, [{ role: "user", content: "hi" }], { meter: modelMeter(settings, AMA, purpose, pass) }, claude as unknown as typeof fetch);
    await ask("screenshot");
    await ask("chat");
    expect(claude).toHaveBeenCalledTimes(2);
  });
});
