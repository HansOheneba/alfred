import { readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { claimUpdate, completeUpdate } from "@/lib/security/idempotency";
import { MemoryFinanceStore } from "@/lib/finance/memory-store";

const mocks = vi.hoisted(() => ({ query: vi.fn(), convert: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/money/convert", () => ({ convertSavedMoney: mocks.convert }));

import { saveAccountSettings } from "@/lib/accounts/settings-store";
import nextConfig, { contentSecurityPolicy } from "@/next.config";

const NOW = new Date("2026-12-02T12:00:00Z");
const ALICE = "00000000-0000-4000-8000-00000000000a";
const BOB = "00000000-0000-4000-8000-00000000000b";

describe("saved chat replies", () => {
  it("are never replayed to someone whose message happens to share the same update id", async () => {
    const store = new MemoryFinanceStore();
    const updateId = 1_000_123_456_789;
    const first = await claimUpdate(store, { updateId, userId: ALICE, now: NOW, staleMs: 60_000 });
    expect(first.kind).toBe("claimed");
    if (first.kind !== "claimed") return;
    await completeUpdate(store, first.rowNumber, { reply: "Alice spent GHS 400 on rent." }, NOW);

    const second = await claimUpdate(store, { updateId, userId: BOB, now: NOW, staleMs: 60_000 });
    expect(second.kind).toBe("claimed");
    expect(JSON.stringify(second)).not.toContain("Alice");
  });

  it("are still replayed to the same person when their message is retried", async () => {
    const store = new MemoryFinanceStore();
    const updateId = 1_000_123_456_790;
    const first = await claimUpdate(store, { updateId, userId: ALICE, now: NOW, staleMs: 60_000 });
    if (first.kind !== "claimed") throw new Error("expected a claim");
    await completeUpdate(store, first.rowNumber, { reply: "Saved." }, NOW);
    expect(await claimUpdate(store, { updateId, userId: ALICE, now: NOW, staleMs: 60_000 })).toMatchObject({ kind: "replay", reply: "Saved." });
  });

  it("don't take over someone else's unfinished turn", async () => {
    const store = new MemoryFinanceStore();
    const updateId = 1_000_123_456_791;
    await claimUpdate(store, { updateId, userId: ALICE, now: new Date(NOW.getTime() - 3_600_000), staleMs: 60_000 });
    const second = await claimUpdate(store, { updateId, userId: BOB, now: NOW, staleMs: 60_000 });
    expect(second).toMatchObject({ kind: "claimed" });
    expect(second).not.toHaveProperty("recovered");
    expect((await store.findProcessedUpdates(String(updateId))).filter((row) => row.userId === ALICE)).toHaveLength(1);
  });
});

describe("linking Telegram from Settings", () => {
  const row = {
    preferred_name: "Fictional", currency: "GHS", timezone: "Africa/Accra", communication_preference: "concise", financial_goals: "",
    telegram_user_id: null, locked_at: null, morning_enabled: true, commute_enabled: true, evening_enabled: true,
    morning_minute: 480, commute_minute: 780, evening_minute: 1140,
  };
  const next = {
    preferredName: "Fictional", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise" as const, financialGoals: "",
    telegramUserId: "987654321", telegramLocked: false, morningEnabled: true, commuteEnabled: true, eveningEnabled: true,
    morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00",
  };

  beforeEach(() => {
    mocks.query.mockReset().mockImplementation(async (_settings: unknown, sql: string) => (/select/i.test(sql) && /preferred_name/.test(sql) ? [row] : []));
    mocks.convert.mockReset().mockResolvedValue({ ok: true, converted: 1 });
  });

  it("never saves a typed Telegram ID, since nothing proves the person owns it", async () => {
    expect(await saveAccountSettings({ projectRef: "synthetic-only" } as never, ALICE, next)).toEqual({ ok: true });
    const writes = mocks.query.mock.calls.map(([, sql]) => String(sql));
    expect(writes.some((sql) => /telegram_accounts/i.test(sql) && /update/i.test(sql))).toBe(false);
  });

  it("can't be done from the browser through Supabase either", async () => {
    const migration = await readFile("supabase/migrations/20261202150000_telegram_id_server_only.sql", "utf8");
    expect(migration).toMatch(/revoke update \(telegram_user_id, updated_at\) on table public\.telegram_accounts from authenticated/);
    expect(migration).toMatch(/drop policy if exists telegram_accounts_update/);
  });
});

describe("browser security headers", () => {
  it("keep Alfred out of other sites' frames and limit where pages can connect", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((rule) => rule.source === "/:path*")!;
    const header = (key: string) => all.headers.find((item) => item.key === key)?.value;
    expect(header("X-Frame-Options")).toBe("DENY");
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(header("Strict-Transport-Security")).toMatch(/max-age=\d+/);
    expect(header("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    // The service worker keeps its stricter policy, because later rules win.
    expect(rules.at(-1)?.source).toBe("/sw.js");
  });

  it("allow the Supabase project for sign-in and live updates, and nothing else outside Alfred", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://synthetic.supabase.co");
    const policy = contentSecurityPolicy({ NODE_ENV: "production", VERCEL_ENV: "production" });
    vi.unstubAllEnvs();
    expect(policy).toContain("connect-src 'self' https://synthetic.supabase.co wss://synthetic.supabase.co;");
    expect(policy).toContain("script-src 'self' 'unsafe-inline';");
    expect(policy).not.toContain("unsafe-eval");
    expect(policy).not.toContain("vercel.live");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("form-action 'self'");
    expect(policy).toContain("media-src 'self' blob:;");
  });

  it("let the Vercel toolbar load on test builds and dev tools work locally", () => {
    expect(contentSecurityPolicy({ NODE_ENV: "production", VERCEL_ENV: "preview" })).toContain("https://vercel.live");
    expect(contentSecurityPolicy({ NODE_ENV: "development" })).toContain("'unsafe-eval'");
  });
});
