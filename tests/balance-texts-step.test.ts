import { beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ query: vi.fn(), requireOwner: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: hooks.query }));
vi.mock("@/lib/web/api", async (load) => ({ ...await load<typeof import("@/lib/web/api")>(), requireOwner: hooks.requireOwner }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

import { GET } from "@/app/api/bank/first-text/route";
import { afterSave, afterTexts, SAMPLE_TEXT, SAMPLE_TEXT_HREF, showsBalanceTexts } from "@/lib/onboarding/balance-texts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";

describe("where Connect balance texts shows", () => {
  it("shows on an iPhone only, and only while bank texts are on", () => {
    expect(showsBalanceTexts(IPHONE, true)).toBe(true);
    expect(showsBalanceTexts(IPHONE, false)).toBe(false);
    for (const other of [IPAD, ANDROID, MAC, "", null]) expect(showsBalanceTexts(other, true)).toBe(false);
  });

  it("comes right after the answers are saved, before the home screen steps", () => {
    expect(afterSave({ balanceTexts: true, homeScreen: true })).toBe("texts");
    expect(afterSave({ balanceTexts: false, homeScreen: true })).toBe("home");
    expect(afterSave({ balanceTexts: false, homeScreen: false })).toBe("first");
  });

  it("can be skipped: leaving it goes on to the rest of onboarding", () => {
    expect(afterTexts({ homeScreen: true })).toBe("home");
    expect(afterTexts({ homeScreen: false })).toBe("first");
  });

  it("fills in a made-up test text that names no real person", () => {
    expect(SAMPLE_TEXT).toContain("Alfred Test");
    expect(SAMPLE_TEXT_HREF.startsWith("sms:&body=")).toBe(true);
    expect(decodeURIComponent(SAMPLE_TEXT_HREF.slice("sms:&body=".length))).toBe(SAMPLE_TEXT);
  });
});

describe("GET /api/bank/first-text", () => {
  const owner = { profile: { profileId: "00000000-0000-4000-8000-0000000000c4" }, settings: { supabase: {} } };
  const at = (iso: string) => new Date(iso);
  const testRow = { receipt: { dropped: false, receivedAt: "2026-12-04T10:00:00.000Z", amount: "1.00", currency: "GHS", direction: "in", type: "payment", status: "would_log", counterpartyHint: "ALFRED TEST", fee: "0.00", transactionId: "0000000000" }, created_at: at("2026-12-04T10:00:01Z") };
  const liveRow = { direction: "out", amount: "45", currency: "GHS", counterparty: "KOFI CHOP BAR", transaction_id: "00000000-0000-4000-8000-0000000000d1", category: "Eating out", created_at: at("2026-12-04T10:00:05Z") };
  const answer = (live: unknown[], test: unknown[]) => hooks.query.mockImplementation(async (_settings: unknown, sql: string) => (sql.includes("sms_test_receipts") ? test : live));
  const read = async () => (await (await GET()).json()) as { ok: boolean; first: unknown };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ALFRED_BANK_TEXTS = "on";
    hooks.requireOwner.mockResolvedValue(owner);
  });

  it("keeps waiting while nothing has arrived since the key was made", async () => {
    answer([], []);
    expect(await read()).toEqual({ ok: true, first: null });
    for (const [, sql, values] of hooks.query.mock.calls) {
      expect(sql).toContain("created_at >= t.created_at");
      expect(values).toEqual([owner.profile.profileId]);
    }
  });

  it("flips to Test received on a read test receipt, with nothing logged", async () => {
    answer([], [testRow]);
    expect((await read()).first).toEqual({ mode: "test", direction: "in", amount: "1.00", currency: "GHS", payee: "Alfred Test" });
  });

  it("skips test texts the phone or server dropped", async () => {
    answer([], []);
    await read();
    const testSql = hooks.query.mock.calls.map(([, sql]) => sql as string).find((sql) => sql.includes("sms_test_receipts"));
    expect(testSql).toContain("receipt->>'dropped' = 'false'");
  });

  it("flips to Connected on a real text, with what it was logged as", async () => {
    answer([liveRow], []);
    expect((await read()).first).toEqual({ mode: "live", direction: "out", amount: "45.00", currency: "GHS", payee: "Kofi Chop Bar", category: "Eating out", transactionId: liveRow.transaction_id });
  });

  it("shows whichever arrived first", async () => {
    answer([liveRow], [testRow]);
    expect((await read()).first).toMatchObject({ mode: "test" });
    answer([{ ...liveRow, created_at: at("2026-12-04T09:59:00Z") }], [testRow]);
    expect((await read()).first).toMatchObject({ mode: "live" });
  });

  it("answers nothing while bank texts are off", async () => {
    delete process.env.ALFRED_BANK_TEXTS;
    expect((await GET()).status).toBe(410);
    expect(hooks.query).not.toHaveBeenCalled();
  });
});
