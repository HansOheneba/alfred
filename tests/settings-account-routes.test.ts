import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  query: vi.fn(),
  generateLink: vi.fn(),
  send: vi.fn(),
  allow: vi.fn(),
}));
vi.mock("@/lib/supabase/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/supabase/session")>()), getAuthUser: mocks.user }));
vi.mock("@/lib/web/invited", () => ({ notInvitedResponse: async () => null }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: {} }), getDatabaseSettings: () => ({}) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/security/db-rate-limit", () => ({ DbRateLimiter: class { allow = mocks.allow; } }));
vi.mock("@/lib/email/resend", () => ({
  readResendConfig: () => ({ apiKey: "fictional", from: "alfred@example.invalid" }),
  otpEmail: async (code: string) => ({ subject: "Your code", html: code, text: code }),
  sendResendEmail: mocks.send,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { admin: { generateLink: mocks.generateLink } } }) }));

import { POST as postEmail } from "@/app/api/account/email/route";
import { POST as postReminders } from "@/app/api/settings/reminders/route";

// A synthetic person; nothing here reaches a real account or inbox.
const user = { id: "00000000-0000-4000-8000-0000000000d4", email: "ama@example.invalid", hasPassword: false };
const post = (path: string, value: unknown, origin = "https://alfred.example") =>
  new Request(`https://alfred.example${path}`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(value) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fictional.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fictional-service-key");
  mocks.user.mockResolvedValue(user);
  mocks.allow.mockResolvedValue(true);
  mocks.send.mockResolvedValue({ ok: true });
  mocks.generateLink.mockResolvedValue({ data: { properties: { email_otp: "481920" } }, error: null });
});

describe("POST /api/settings/reminders", () => {
  it("has no reminder strength to save any more", async () => {
    mocks.query.mockResolvedValue([{ owner_id: user.id }]);
    const response = await postReminders(post("/api/settings/reminders", { strength: "wont_let_go" }));
    expect(response.status).toBe(400);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("refuses another site or no session", async () => {
    expect((await postReminders(post("/api/settings/reminders", { budgetAlerts: false }, "https://elsewhere.example"))).status).toBe(403);
    mocks.user.mockResolvedValue(null);
    expect((await postReminders(post("/api/settings/reminders", { budgetAlerts: false }))).status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  const fromApp = (value: unknown, authorization = "Bearer fictional.app.token") =>
    new Request("https://alfred.example/api/settings/reminders", { method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(value) });

  it("takes a switch from the iPhone app, which signs in with its token and sends no Origin", async () => {
    mocks.query.mockResolvedValue([]);
    const response = await postReminders(fromApp({ newsEmails: false }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, newsEmails: false });
    expect(mocks.query).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("news"), expect.arrayContaining([user.id, false]));
  });

  it("still refuses a cookie request with no Origin, or one whose Authorization isn't a Bearer token", async () => {
    const noOrigin = new Request("https://alfred.example/api/settings/reminders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ budgetAlerts: false }) });
    expect((await postReminders(noOrigin)).status).toBe(403);
    expect((await postReminders(fromApp({ budgetAlerts: false }, "Basic fictional"))).status).toBe(403);
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });
});

describe("POST /api/account/email", () => {
  const hash = (code: string) => createHash("sha256").update(`${user.id}:${code}`).digest("hex");
  const waiting = (code: string, extra: Partial<{ attempts: number; expired: boolean }> = {}) =>
    mocks.query.mockImplementation(async (_settings: unknown, sql: string) => (/^\s*select code_hash/.test(sql) ? [{ code_hash: hash(code), attempts: 0, expired: false, ...extra }] : []));

  it("first sends a code to the current address, never the new one", async () => {
    mocks.query.mockResolvedValue([]);
    const response = await postEmail(post("/api/account/email", { email: " New@Example.invalid " }));
    expect(await response.json()).toEqual({ ok: true, step: "current" });
    expect(mocks.generateLink).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ to: user.email, text: expect.stringMatching(/^\d{6}$/) }));
    const saved = mocks.query.mock.calls.find(([, sql]) => /insert into public\.email_change_requests/.test(String(sql)))!;
    expect(saved[2]).toEqual([user.id, "new@example.invalid", expect.not.stringMatching(/^\d{6}$/), expect.any(Number)]);
  });

  it("with the current inbox's code, emails the new address and tells the current one", async () => {
    waiting("135790");
    const response = await postEmail(post("/api/account/email", { email: "new@example.invalid", code: "135790" }));
    expect(await response.json()).toEqual({ ok: true, step: "new" });
    expect(mocks.generateLink).toHaveBeenCalledWith({ type: "email_change_new", email: user.email, newEmail: "new@example.invalid" });
    expect(mocks.send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ to: "new@example.invalid", text: "481920" }));
    expect(mocks.send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ to: user.email, subject: "Your Alfred email is changing" }));
  });

  it("won't send to the new address on a session alone: a wrong, used up or expired code stops it", async () => {
    waiting("135790");
    expect((await postEmail(post("/api/account/email", { email: "new@example.invalid", code: "000000" }))).status).toBe(400);
    expect(mocks.query.mock.calls.some(([, sql]) => /attempts = attempts \+ 1/.test(String(sql)))).toBe(true);
    waiting("135790", { attempts: 5 });
    expect((await postEmail(post("/api/account/email", { email: "new@example.invalid", code: "135790" }))).status).toBe(400);
    waiting("135790", { expired: true });
    expect((await postEmail(post("/api/account/email", { email: "new@example.invalid", code: "135790" }))).status).toBe(400);
    mocks.query.mockResolvedValue([]);
    expect((await postEmail(post("/api/account/email", { email: "other@example.invalid", code: "135790" }))).status).toBe(400);
    expect((await postEmail(post("/api/account/email", { email: "new@example.invalid", code: "12ab" }))).status).toBe(400);
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });

  it("refuses a bad address, the same address, or too many asks", async () => {
    expect((await postEmail(post("/api/account/email", { email: "not an email" }))).status).toBe(400);
    expect((await postEmail(post("/api/account/email", { email: user.email }))).status).toBe(400);
    mocks.allow.mockResolvedValue(false);
    expect((await postEmail(post("/api/account/email", { email: "new@example.invalid" }))).status).toBe(429);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("says when another account already has the address", async () => {
    waiting("135790");
    mocks.generateLink.mockResolvedValue({ data: null, error: { message: "A user with this email address has already been registered" } });
    const response = await postEmail(post("/api/account/email", { email: "taken@example.invalid", code: "135790" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ ok: false, text: "Another account uses that email." });
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
