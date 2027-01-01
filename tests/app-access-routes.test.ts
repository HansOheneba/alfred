import { beforeEach, describe, expect, it, vi } from "vitest";

const APP_PERSON = "11111111-1111-4111-8111-111111111111", COOKIE_PERSON = "22222222-2222-4222-8222-222222222222";
const mocks = vi.hoisted(() => ({
  headers: new Headers(), signedInAt: 0,
  deleteData: vi.fn(), close: vi.fn(), startEmail: vi.fn(), startPassword: vi.fn(), savePassword: vi.fn(), feedback: vi.fn(), checkIn: vi.fn(),
  announce: vi.fn(), answer: vi.fn(), onboard: vi.fn(), moveSetup: vi.fn(), dismiss: vi.fn(), replaceKey: vi.fn(), forgetKeys: vi.fn(), unlink: vi.fn(), query: vi.fn(),
  milestones: vi.fn(), logged: vi.fn(),
}));
const claimsOf = (sub: string) => ({ sub, email: "ama.mensah@example.com", amr: [{ timestamp: mocks.signedInAt }], user_metadata: {}, app_metadata: {} });

vi.mock("next/cache", () => ({ io: async () => {} }));
vi.mock("next/server", () => ({ after: vi.fn(), connection: async () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => mocks.headers }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: {
    signOut: async () => ({}),
    getClaims: async (token?: string) => {
      if (token === undefined) return mocks.headers.get("cookie") ? { data: { claims: claimsOf(COOKIE_PERSON) } } : { data: null };
      return token === "good.app.token" ? { data: { claims: claimsOf(APP_PERSON) } } : { data: null, error: new Error("Invalid JWT") };
    },
  } }),
}));
vi.mock("@/lib/accounts/settings-store", () => ({
  openAccount: async () => "ready",
  openOwnerProfile: async (_settings: unknown, user: { id: string }) => ({ profileId: user.id, timezone: "Africa/Accra", currency: "GHS", preferredName: "Ama" }),
}));
vi.mock("@/lib/accounts/supabase-directory", () => ({ createSupabaseAccountDirectory: () => ({ loadOwner: async (id: string) => ({ profileId: id, timezone: "Africa/Accra" }) }) }));
vi.mock("@/lib/accounts/supabase-messages", () => ({ createSupabaseMessageLog: () => ({}) }));
vi.mock("@/lib/supabase/finance-store", () => ({ createSupabaseFinanceStore: () => ({}) }));
vi.mock("@/lib/env", () => ({ getStudioSettings: () => ({ supabase: {} }), getDatabaseSettings: () => ({}) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/security/db-rate-limit", () => ({ DbRateLimiter: class { allow = async () => true; } }));
vi.mock("@/lib/email/resend", () => ({ readResendConfig: () => ({}), otpEmail: async () => ({}), sendResendEmail: async () => ({ ok: true }) }));
vi.mock("@/lib/accounts/delete-data", () => ({ deleteOwnerData: mocks.deleteData }));
vi.mock("@/lib/accounts/close-account", () => ({ closeAccount: mocks.close }));
vi.mock("@/lib/accounts/email-change", () => ({ startEmailChange: mocks.startEmail, checkCurrentCode: vi.fn(), emailChangeNotice: vi.fn() }));
vi.mock("@/lib/accounts/password-change", async (load) => ({ ...(await load<typeof import("@/lib/accounts/password-change")>()), startPasswordCode: mocks.startPassword, savePassword: mocks.savePassword }));
vi.mock("@/lib/feedback/email", () => ({ readFeedbackRecipients: () => [], emailFeedback: vi.fn() }));
vi.mock("@/lib/feedback/storage", () => ({ feedbackBucket: () => null }));
vi.mock("@/lib/feedback/send", async (load) => ({ ...(await load<typeof import("@/lib/feedback/send")>()), sendFeedback: mocks.feedback }));
vi.mock("@/lib/milestones/store", () => ({ checkInToday: mocks.checkIn, loadMilestones: mocks.milestones, loggedForYouToday: mocks.logged }));
vi.mock("@/lib/announcements/store", () => ({ announceOnHome: mocks.announce, answerAnnouncement: mocks.answer, coveredByOnboarding: vi.fn() }));
vi.mock("@/lib/onboarding/store", () => ({ saveOnboarding: mocks.onboard, loadOnboardingStatus: async () => ({ onboarded: false, currency: "GHS" }) }));
vi.mock("@/lib/onboarding/chat-setup", async (load) => ({ ...(await load<typeof import("@/lib/onboarding/chat-setup")>()), moveSetup: mocks.moveSetup, offerSetupAgain: async () => {} }));
vi.mock("@/lib/bank/automated-logging-store", () => ({
  dismissLoggingBanner: mocks.dismiss, unlinkAutomatedLogging: mocks.unlink,
  loadAutomatedLogging: async () => ({ status: "on", lastText: "2026-12-29T09:00:00.000Z", problem: "no_text" }), showsLoggingBanner: async () => false,
}));
vi.mock("@/lib/bank/ingest-keys", () => ({ replaceIngestKey: mocks.replaceKey, forgetEarlierKeys: mocks.forgetKeys }));

import { DELETE as closeAccount } from "@/app/api/account/route";
import { DELETE as deleteData } from "@/app/api/account/data/route";
import { POST as changeEmail } from "@/app/api/account/email/route";
import { POST as changePassword } from "@/app/api/account/password/route";
import { POST as announce } from "@/app/api/announcements/route";
import { POST as answerAnnouncement } from "@/app/api/announcements/answer/route";
import { GET as readLogging } from "@/app/api/bank/automation/route";
import { DELETE as dismissBanner } from "@/app/api/bank/automation/banner/route";
import { POST as unlink } from "@/app/api/bank/automation/unlink/route";
import { DELETE as turnOff, POST as makeKey } from "@/app/api/bank/token/route";
import { POST as sendFeedback } from "@/app/api/feedback/route";
import { GET as readMilestones, POST as looksRight } from "@/app/api/milestones/route";
import { GET as readOnboarding, POST as finishOnboarding } from "@/app/api/onboarding/route";
import { POST as chatStep } from "@/app/api/onboarding/texts/chat-step/route";

const send = (handler: (request: Request) => Promise<Response>, method: string, body: unknown, headers: Record<string, string>) => {
  const form = body instanceof FormData;
  mocks.headers = new Headers({ host: "alfred.example", ...headers });
  return handler(new Request("https://alfred.example/api", { method, headers: { ...(form ? {} : { "content-type": "application/json" }), ...headers }, ...(method === "GET" ? {} : { body: form ? body : JSON.stringify(body) }) }));
};
const app = { authorization: "Bearer good.app.token" };
const feedbackForm = () => { const form = new FormData(); form.set("body", "The chart is hard to read"); return form; };
const checkIn = { enabled: true, time: "08:00" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fictional.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "fictional");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fictional");
  vi.stubEnv("ALFRED_BANK_TEXTS", "on");
  mocks.signedInAt = Math.floor(Date.now() / 1000);
  mocks.savePassword.mockResolvedValue(true);
  mocks.startEmail.mockResolvedValue("123456");
  mocks.startPassword.mockResolvedValue("123456");
  mocks.feedback.mockResolvedValue({ id: "f1" });
  mocks.announce.mockResolvedValue(null);
  mocks.onboard.mockResolvedValue({ tracked: [] });
  mocks.moveSetup.mockResolvedValue("moved");
  mocks.unlink.mockResolvedValue(true);
  mocks.query.mockResolvedValue([]);
});

const writes = [
  { name: "DELETE /api/account", handler: closeAccount, method: "DELETE", body: {}, effect: mocks.close },
  { name: "DELETE /api/account/data", handler: deleteData, method: "DELETE", body: {}, effect: mocks.deleteData },
  { name: "POST /api/account/email", handler: changeEmail, method: "POST", body: { email: "new@example.com" }, effect: mocks.startEmail },
  { name: "POST /api/account/password", handler: changePassword, method: "POST", body: { password: "Fictional-words-1" }, effect: mocks.savePassword },
  { name: "POST /api/feedback", handler: sendFeedback, method: "POST", body: feedbackForm, effect: mocks.feedback },
  { name: "POST /api/milestones", handler: looksRight, method: "POST", body: { answer: "looks_right" }, effect: mocks.checkIn },
  { name: "POST /api/announcements", handler: announce, method: "POST", body: {}, effect: mocks.announce },
  { name: "POST /api/announcements/answer", handler: answerAnnouncement, method: "POST", body: { id: "balance-texts", answer: "set_up" }, effect: mocks.answer },
  { name: "POST /api/onboarding", handler: finishOnboarding, method: "POST", body: { preferredName: "Ama", checkIns: { morning: checkIn, afternoon: { ...checkIn, time: "13:00" }, evening: { ...checkIn, time: "19:00" } } }, effect: mocks.onboard },
  { name: "POST /api/onboarding/texts/chat-step", handler: chatStep, method: "POST", body: { step: "copy" }, effect: mocks.moveSetup },
  { name: "DELETE /api/bank/automation/banner", handler: dismissBanner, method: "DELETE", body: {}, effect: mocks.dismiss },
];
const bodyOf = (body: unknown) => (typeof body === "function" ? (body as () => FormData)() : body);

describe.each(writes)("$name from the iPhone app", ({ handler, method, body, effect }) => {
  it("acts for the person the token names, even when someone else's cookie comes along", async () => {
    expect((await send(handler, method, bodyOf(body), { ...app, cookie: "session=1" })).status).toBe(200);
    expect(effect).toHaveBeenCalledOnce();
    expect(JSON.stringify(effect.mock.calls)).toContain(APP_PERSON);
    expect(JSON.stringify(effect.mock.calls)).not.toContain(COOKIE_PERSON);
  });

  it.each([
    ["a token that fails verification", { authorization: "Bearer forged.token", cookie: "session=1" }, 401],
    ["a forged token on the web's own origin", { authorization: "Bearer forged.token", cookie: "session=1", origin: "https://alfred.example" }, 401],
    ["another site using a signed-in cookie", { cookie: "session=1", origin: "https://elsewhere.example" }, 403],
    ["a cookie with no Origin", { cookie: "session=1" }, 403],
  ])("refuses %s", async (_name, headers, status) => {
    expect((await send(handler, method, bodyOf(body), headers as Record<string, string>)).status).toBe(status);
    expect(effect).not.toHaveBeenCalled();
  });
});

describe("routes with no origin check of their own", () => {
  it.each([
    ["turning automated logging off", turnOff, "DELETE", mocks.forgetKeys],
    ["unlinking", unlink, "POST", mocks.unlink],
    ["asking for a key", makeKey, "POST", mocks.replaceKey],
  ] as const)("refuse a forged token for %s instead of using the cookie", async (_name, handler, method, effect) => {
    expect((await send(handler as (request: Request) => Promise<Response>, method, {}, { authorization: "Bearer forged.token", cookie: "session=1" })).status).toBe(401);
    expect(effect).not.toHaveBeenCalled();
  });
});

describe("changing the password from the app", () => {
  it("asks for an emailed code when the sign-in is older than ten minutes", async () => {
    mocks.signedInAt -= 11 * 60;
    const response = await send(changePassword, "POST", { password: "Fictional-words-1" }, app);
    expect(await response.json()).toEqual({ ok: true, step: "code" });
    expect(mocks.savePassword).not.toHaveBeenCalled();
  });
});

describe("what the app can read", () => {
  it("gives milestones with today's automatically logged payments, or null when they're off", async () => {
    const payment = { id: "t1", description: "Chop Bar", category: "Food", type: "expense", amount: "45.00", currency: "GHS", time: "9:00 AM" };
    mocks.milestones.mockResolvedValue({ daysThisWeek: 2 });
    mocks.logged.mockResolvedValue([payment]);
    expect(await (await send(readMilestones, "GET", null, app)).json()).toEqual({ ok: true, ownerId: APP_PERSON, milestones: { progress: { daysThisWeek: 2 }, loggedForYou: [payment] } });
    expect(mocks.logged).toHaveBeenCalledWith({}, APP_PERSON, "Africa/Accra", expect.any(Date));
    mocks.milestones.mockResolvedValue(null);
    expect(await (await send(readMilestones, "GET", null, app)).json()).toMatchObject({ milestones: null });
  });

  it("gives automated logging's status, its problem and the last payment it logged", async () => {
    const row = { transaction_id: "t1", description: "Chop Bar", category: "Food", payment_method: "MoMo", type: "expense", amount: "45.00", currency: "GHS", created_at: new Date("2026-12-29T09:00:00Z") };
    mocks.query.mockResolvedValue([row]);
    expect(await (await send(readLogging, "GET", null, app)).json()).toEqual({
      ok: true, ownerId: APP_PERSON, banner: false,
      logging: { status: "on", lastText: "2026-12-29T09:00:00.000Z", problem: "no_text" },
      lastPayment: { id: "t1", description: "Chop Bar", category: "Food", paymentMethod: "MoMo", type: "expense", amount: "45.00", currency: "GHS", loggedAt: "2026-12-29T09:00:00.000Z" },
    });
    mocks.query.mockResolvedValue([{ ...row, payment_method: "Account not known yet" }]);
    expect(await (await send(readLogging, "GET", null, app)).json()).toMatchObject({ lastPayment: { paymentMethod: null } });
    mocks.query.mockResolvedValue([]);
    expect(await (await send(readLogging, "GET", null, app)).json()).toMatchObject({ lastPayment: null });
    vi.stubEnv("ALFRED_BANK_TEXTS", "off");
    expect((await send(readLogging, "GET", null, app)).status).toBe(410);
  });

  it("gives what onboarding needs to start, with currencies near the person", async () => {
    expect(await (await send(readOnboarding, "GET", null, { ...app, "x-vercel-ip-country": "GH" })).json()).toEqual({ ok: true, onboarded: false, currency: "GHS", nearbyCurrencies: ["GHS", "XOF", "NGN"], suggestedName: "" });
  });

  it.each([["milestones", readMilestones], ["automated logging", readLogging], ["onboarding", readOnboarding]] as const)("keeps %s from a forged token", async (_name, handler) => {
    expect((await send(handler, "GET", null, { authorization: "Bearer forged.token", cookie: "session=1" })).status).toBe(401);
  });
});
