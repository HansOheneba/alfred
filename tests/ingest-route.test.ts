import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ownerForToken: vi.fn(),
  ingestBankMessages: vi.fn(),
  query: vi.fn(),
}));

vi.mock("@/lib/bank/service", () => ({ ownerForToken: mocks.ownerForToken, ingestBankMessages: mocks.ingestBankMessages, announceWhenQuiet: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: () => ({ projectRef: "test" }) }));
vi.mock("@/lib/security/db-rate-limit", () => ({
  DbRateLimiter: class {
    async allow() {
      return true;
    }
  },
}));

import { after } from "next/server";

import { POST } from "@/app/api/ingest/sms/route";

const KEY = { authorization: "Bearer alf_test" };
const PAYMENT = "Payment made for GHS 5.00 to FICTIONAL SHOP Current Balance: GHS 95.00 Available Balance: GHS 95.00.";

function logged(spy: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return spy.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);
}

function send(body: string, headers: Record<string, string> = {}): Promise<Response> {
  return POST(new Request("https://alfred.test/api/ingest/sms", { method: "POST", headers: { ...KEY, ...headers }, body }));
}

describe("SMS ingest", () => {
  beforeEach(() => {
    mocks.ownerForToken.mockResolvedValue({ profile: { profileId: "owner-1", currency: "GHS" }, testMode: false });
    mocks.ingestBankMessages.mockResolvedValue({ outcomes: [], duplicates: 0, found: 1 });
    mocks.query.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("logs a missing key", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await POST(new Request("https://alfred.test/api/ingest/sms", { method: "POST", body: JSON.stringify({ text: PAYMENT }) }));
    expect(response.status).toBe(401);
    expect(logged(info)).toEqual([expect.objectContaining({ event: "sms_ingest_rejected", reason: "missing_key" })]);
  });

  it("checks the key before the body, so a bad key never counts as an empty ping", async () => {
    mocks.ownerForToken.mockResolvedValue(null);
    vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await send("   ");
    expect(response.status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("notes a turned-away key against the phone that sent it, so the app can say it tried with an old key", async () => {
    mocks.ownerForToken.mockResolvedValue(null);
    vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await send(JSON.stringify({ text: PAYMENT }), { "x-alfred-account": "0123456789abcdef", "x-alfred-shortcut": "2" });
    expect(response.status).toBe(401);
    expect(mocks.query).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("last_rejected_at = now()"), ["0123456789abcdef", "old_key"]);
  });

  it("notes nothing for an account header that isn't one Alfred hands out", async () => {
    mocks.ownerForToken.mockResolvedValue(null);
    vi.spyOn(console, "info").mockImplementation(() => {});
    await send(JSON.stringify({ text: PAYMENT }), { "x-alfred-account": "owner-1' or 1=1" });
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("remembers an empty ping and logs its shape without any message text", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await send("   ", { "content-type": "text/plain; charset=utf-8" });
    expect(response.status).toBe(400);
    expect(logged(info)).toEqual([
      expect.objectContaining({ event: "sms_ingest_rejected", reason: "no_text", contentType: "text/plain; charset=utf-8", bodyBytes: 3, blankBody: true }),
    ]);
    expect(mocks.query).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("last_empty_at"), ["owner-1"]);
  });

  it("treats a JSON body with empty text as the same ping", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await send(JSON.stringify({ text: "  " }), { "content-type": "application/json" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, error: "empty" });
    expect(mocks.ingestBankMessages).not.toHaveBeenCalled();
  });

  it("logs a payment text with the time it reached the phone", async () => {
    const at = new Date(Date.now() - 3_600_000).toISOString();
    const response = await send(JSON.stringify({ text: PAYMENT, receivedAt: at }), { "content-type": "application/json" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, outcome: "logged", found: 1, duplicates: 0, needsLabel: 0 });
    expect(mocks.ingestBankMessages).toHaveBeenCalledWith(expect.anything(), expect.anything(), PAYMENT, { channel: "shortcut", receivedAt: new Date(at), withoutAI: false });
  });

  it("ignores a received time in the future", async () => {
    await send(JSON.stringify({ text: PAYMENT, receivedAt: new Date(Date.now() + 86_400_000).toISOString() }));
    expect(mocks.ingestBankMessages.mock.calls[0][3].receivedAt).toBeUndefined();
  });

  it.each([
    ["a verification code", "Your verification code is 482913. Your GHS 20.00 balance is ready.", "credential"],
    ["a personal text", "I still owe you the GHS 50 balance", "no_payment_phrase"],
  ])("drops %s that a changed Shortcut sent, and keeps nothing", async (_label, text, reason) => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await send(JSON.stringify({ text }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ ok: false, error: "dropped", reason });
    expect(mocks.ingestBankMessages).not.toHaveBeenCalled();
  });

  it.each([
    ["a payment text", PAYMENT, true],
    ["a text that isn't a payment", "I still owe you the GHS 50 balance", false],
  ])("notes when %s came through the automation, so setup can say Got it", async (_label, text, kept) => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    await send(JSON.stringify({ text }));
    for (const [task] of vi.mocked(after).mock.calls) await (task as () => Promise<unknown>)();
    expect(mocks.query).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("last_text_at = now()"), ["owner-1", kept]);
  });

  it.each(["credential", "not_payment"])("counts a text the phone kept to itself (%s) as the automation working, with nothing stored", async (reason) => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await send("", { "x-alfred-skipped": reason });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, outcome: "skipped" });
    expect(mocks.query).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("last_text_at = now(), last_text_kept = false"), ["owner-1"]);
    expect(mocks.query).not.toHaveBeenCalledWith(expect.anything(), expect.stringContaining("last_empty_at"), expect.anything());
    expect(mocks.ingestBankMessages).not.toHaveBeenCalled();
  });

  it("treats an unknown skipped reason as an empty run", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await send("", { "x-alfred-skipped": "anything" })).status).toBe(400);
  });

  it("doesn't count an empty run as a text", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    await send("");
    for (const [task] of vi.mocked(after).mock.calls) await (task as () => Promise<unknown>)();
    expect(mocks.query).not.toHaveBeenCalledWith(expect.anything(), expect.stringContaining("last_text_at"), expect.anything());
  });

  it("masks a long number the Shortcut left in before anything is stored", async () => {
    await send(JSON.stringify({ text: `${PAYMENT} Reference: call 0241234567. Transaction ID: 52135797424.` }));
    expect(mocks.ingestBankMessages.mock.calls[0][2]).toBe(`${PAYMENT} Reference: call ****4567. Transaction ID: 52135797424.`);
  });
});
