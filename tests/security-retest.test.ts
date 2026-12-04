import { readFile } from "node:fs/promises";

import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EMAIL_OTP_LENGTH } from "@/lib/auth/email-otp";

/** A code as long as the ones Supabase sends. */
const SAMPLE_CODE = "4819205736".slice(0, EMAIL_OTP_LENGTH);

import { signedInRecently } from "@/lib/accounts/password-change";
import { databaseLock, INVITE_GATE_SQL, PASSWORD_RULE_SQL, signUpClosed } from "@/lib/auth/invite-gate";
import { callerBucket, callerNetworkBucket, ipv6Prefix64 } from "@/lib/security/caller";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  allow: vi.fn(),
  generateLink: vi.fn(),
  updateUserById: vi.fn(),
  send: vi.fn(),
  later: [] as (() => Promise<void>)[],
  noDatabase: false,
  user: null as null | { id: string; email: string; hasPassword: boolean; signedInAt: number; googleFirstName: null },
}));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/env", async (actual) => ({ ...(await actual<object>()), getDatabaseSettings: () => { if (mocks.noDatabase) throw new Error("Missing required environment variable: SUPABASE_URL"); return { host: "db.example" }; } }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("next/server", async (actual) => ({ ...(await actual<object>()), connection: async () => undefined, after: (task: () => Promise<void>) => { mocks.later.push(task); } }));
vi.mock("@/lib/security/db-rate-limit", () => ({ DbRateLimiter: class { constructor(_s: unknown, public limit: number, public windowMs: number) {} allow = (key: string) => mocks.allow(key, this.limit, this.windowMs); } }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { admin: { generateLink: mocks.generateLink, updateUserById: mocks.updateUserById } } }) }));
vi.mock("@/lib/supabase/session", () => ({ getAuthUser: async () => mocks.user }));
vi.mock("@/lib/web/invited", () => ({ notInvitedResponse: async () => null }));
vi.mock("@/lib/email/resend", async (actual) => ({
  ...(await actual<object>()),
  readResendConfig: () => ({ apiKey: "fictional", from: "alfred@example.invalid" }),
  otpEmail: async (code: string) => ({ subject: "Your code", html: code, text: code }),
  sendResendEmail: mocks.send,
}));

import { POST as setPassword } from "@/app/api/account/password/route";
import { POST as requestCode } from "@/app/api/auth/otp/route";
import { GET as health } from "@/app/api/health/route";

const NOW = Date.UTC(2026, 11, 3, 10, 0, 0);

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  mocks.later.length = 0;
  mocks.noDatabase = false;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fictional.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "fictional-publishable");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fictional-service-key");
  mocks.allow.mockResolvedValue(true);
  mocks.send.mockResolvedValue({ ok: true });
  mocks.generateLink.mockResolvedValue({ data: { properties: { email_otp: SAMPLE_CODE, verification_type: "magiclink" } }, error: null });
  mocks.updateUserById.mockResolvedValue({ data: {}, error: null });
});

describe("invite-only health check", () => {
  const settings = (disable: boolean | null) => vi.fn(async () => new Response(JSON.stringify(disable === null ? {} : { disable_signup: disable }), { status: 200 }));

  it("reads Supabase's own sign-up switch", async () => {
    expect(await signUpClosed("https://x.invalid", "key", settings(true) as unknown as typeof fetch)).toBe("on");
    expect(await signUpClosed("https://x.invalid", "key", settings(false) as unknown as typeof fetch)).toBe("missing");
    expect(await signUpClosed("https://x.invalid", "key", settings(null) as unknown as typeof fetch)).toBe("unknown");
    expect(await signUpClosed(undefined, "key")).toBe("unknown");
  });

  it("tells a missing trigger from a database that isn't Supabase", async () => {
    expect(await databaseLock(async () => true)).toBe("on");
    expect(await databaseLock(async () => false)).toBe("missing");
    expect(await databaseLock(async () => null)).toBe("unknown");
    expect(await databaseLock(async () => { throw new Error("down"); })).toBe("unknown");
  });

  it("finds the trigger in a real database, and notices when it's gone", async () => {
    const db = new PGlite();
    const ready = async () => (await db.query<{ ready: boolean | null }>(INVITE_GATE_SQL)).rows[0].ready;
    expect(await ready()).toBeNull();
    await db.exec("create role anon; create role authenticated; create schema auth; create table auth.users (id uuid primary key, email text);");
    expect(await ready()).toBe(false);
    await db.exec(await readFile("supabase/migrations/20261202160000_invite_only_at_the_database.sql", "utf8").then((sql) => sql.split("-- The browser reads its own profile")[0]).catch(() => ""));
    expect(await ready()).toBe(true);
    // A trigger set to fire only for replication never fires for a sign-up.
    await db.exec("alter table auth.users enable replica trigger require_invite_for_new_user");
    expect(await ready()).toBe(false);
    await db.exec("alter table auth.users enable always trigger require_invite_for_new_user");
    expect(await ready()).toBe(true);
    await db.exec("alter table auth.users disable trigger require_invite_for_new_user");
    expect(await ready()).toBe(false);
    await db.close();
  });

  it("finds the password rule in a real database, and notices when it's gone", async () => {
    const db = new PGlite();
    const ready = async () => (await db.query<{ ready: boolean | null }>(PASSWORD_RULE_SQL)).rows[0].ready;
    expect(await ready()).toBeNull();
    await db.exec("create role anon; create role authenticated; create schema auth; create table auth.users (id uuid primary key, email text, encrypted_password text);");
    expect(await ready()).toBe(false);
    await db.exec(await readFile("supabase/migrations/20261203090000_password_needs_recent_sign_in.sql", "utf8"));
    expect(await ready()).toBe(true);
    await db.exec("alter table auth.users disable trigger require_recent_sign_in_for_password");
    expect(await ready()).toBe(false);
    await db.exec("alter table auth.users enable trigger require_recent_sign_in_for_password; drop table public.password_changes");
    expect(await ready()).toBe(false);
    await db.close();
  });

  it("answers 503 when the password rule is missing, so a deploy without its migration fails", async () => {
    mocks.query.mockImplementation(async (_s: unknown, sql: string) => [{ ready: !sql.includes("require_recent_sign_in_for_password") }]);
    vi.stubGlobal("fetch", settings(true));
    vi.stubEnv("CRON_SECRET", "fictional-cron");
    const response = await health(new Request("https://app.example/api/health", { headers: { authorization: "Bearer fictional-cron" } }));
    vi.unstubAllGlobals();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ status: "failing", checks: { inviteGate: "on", signUpClosed: "on", passwordRule: "missing" } });
  });

  it("answers 503 when the trigger is missing or Supabase still allows sign-ups, so the deploy fails", async () => {
    const answer = async (gate: boolean, signUpOff: boolean) => {
      mocks.query.mockImplementation(async (_s: unknown, sql: string) => (sql.includes("require_invite_for_new_user") ? [{ ready: gate }] : [{ ready: true }]));
      vi.stubGlobal("fetch", settings(signUpOff));
      const response = await health(new Request("https://app.example/api/health"));
      vi.unstubAllGlobals();
      return [response.status, (await response.json()).status];
    };
    expect(await answer(true, true)).toEqual([200, "ok"]);
    expect(await answer(false, true)).toEqual([503, "failing"]);
    expect(await answer(true, false)).toEqual([503, "failing"]);
  });

  it("on a laptop with no Supabase at all, answers ok", async () => {
    mocks.noDatabase = true;
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "");
    const response = await health(new Request("https://app.example/api/health"));
    expect([response.status, (await response.json()).status]).toEqual([200, "ok"]);
  });

  it("on Vercel, a lock it can't confirm counts as missing", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    mocks.query.mockResolvedValue([{ ready: true }]);
    expect((await health(new Request("https://app.example/api/health"))).status).toBe(503);
  });
});

describe("callers on the same IPv6 network", () => {
  it("share one /64 bucket, wherever in the /64 they come from", () => {
    const from = (ip: string) => new Request("https://x", { headers: { "x-vercel-forwarded-for": ip } });
    expect(ipv6Prefix64("2001:db8:aa:bb::1")).toBe("2001:db8:aa:bb");
    expect(ipv6Prefix64("2001:db8::1")).toBe("2001:db8:0:0");
    expect(ipv6Prefix64("::1")).toBe("0:0:0:0");
    expect(ipv6Prefix64("2001:0DB8:00aa:00bb:1:2:3:4".toLowerCase())).toBe("2001:db8:aa:bb");
    const a = from("2001:db8:aa:bb:1111:2222:3333:4444");
    const b = from("2001:db8:aa:bb:ffff::9");
    expect(callerNetworkBucket(a, "n")).toBe(callerNetworkBucket(b, "n"));
    expect(callerBucket(a, "n")).not.toBe(callerBucket(b, "n"));
    expect(callerNetworkBucket(from("2001:db8:aa:bc::1"), "n")).not.toBe(callerNetworkBucket(a, "n"));
    expect(callerNetworkBucket(from("203.0.113.7"), "n")).toBe(callerBucket(from("203.0.113.7"), "n"));
  });
});

describe("asking for a sign-in code", () => {
  const ask = (email: string, ip = "2001:db8:aa:bb::7") =>
    requestCode(new Request("https://app.example/api/auth/otp", { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": ip }, body: JSON.stringify({ email, mode: "sign-in" }) }));
  const accounts = (known: boolean) =>
    mocks.query.mockImplementation(async (_s: unknown, sql: string) => (/auth\.users/.test(sql) && known ? [{ "?column?": 1 }] : []));

  it("answers before anything about the email is looked up, the same for members and strangers", async () => {
    let release = () => {};
    mocks.generateLink.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ data: { properties: { email_otp: SAMPLE_CODE, verification_type: "magiclink" } }, error: null }); }));
    for (const known of [true, false]) {
      accounts(known);
      mocks.query.mockClear();
      const response = await ask(known ? "member@example.invalid" : "stranger@example.invalid");
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      // Nothing about the email has been read yet when the answer goes back.
      expect(mocks.query).not.toHaveBeenCalled();
      expect(mocks.generateLink).not.toHaveBeenCalled();
    }
    accounts(true);
    const member = mocks.later.shift()!();
    await vi.waitFor(() => expect(mocks.generateLink).toHaveBeenCalledTimes(1));
    release();
    await member;
    expect(mocks.send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ to: "member@example.invalid" }));
    accounts(false);
    await mocks.later.shift()!();
    expect(mocks.generateLink).toHaveBeenCalledTimes(1);
  });

  it("limits each address, each IPv6 /64 and each email; the hourly cap counts only codes that go out", async () => {
    accounts(false);
    await ask("stranger@example.invalid");
    await Promise.all(mocks.later.splice(0).map((task) => task()));
    const keys = mocks.allow.mock.calls.map(([key, limit, windowMs]) => ({ key: String(key).split(":")[0], limit, windowMs }));
    expect(keys).toEqual([
      { key: "otp-device", limit: 10, windowMs: 15 * 60_000 },
      { key: "otp-network", limit: 30, windowMs: 15 * 60_000 },
      { key: "otp", limit: 5, windowMs: 15 * 60_000 },
    ]);
    mocks.allow.mockClear();
    accounts(true);
    await ask("member@example.invalid");
    await Promise.all(mocks.later.splice(0).map((task) => task()));
    expect(mocks.allow.mock.calls.map(([key]) => key)).toContain("otp-all");
  });

  it("turns away one /64 stepping through addresses once it has used its share", async () => {
    const used = new Map<string, number>();
    mocks.allow.mockImplementation(async (key: string, limit: number) => { const hits = (used.get(key) ?? 0) + 1; used.set(key, hits); return hits <= limit; });
    accounts(false);
    const answers: number[] = [];
    for (let host = 1; host <= 31; host++) answers.push((await ask(`person${host}@example.invalid`, `2001:db8:aa:bb::${host.toString(16)}`)).status);
    expect(answers.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(answers[30]).toBe(429);
    // Someone on another network is unaffected.
    expect((await ask("member@example.invalid", "2001:db8:cc:dd::1")).status).toBe(200);
  });

  it("an attacker's requests for addresses with no account never use up the hourly cap", async () => {
    let sent = 0;
    mocks.allow.mockImplementation(async (key: string) => (key === "otp-all" ? ++sent <= 200 : true));
    accounts(false);
    for (let i = 0; i < 300; i++) await ask(`nobody${i}@example.invalid`, `198.51.100.${i % 250}`);
    await Promise.all(mocks.later.splice(0).map((task) => task()));
    expect(sent).toBe(0);
    accounts(true);
    await ask("member@example.invalid");
    await Promise.all(mocks.later.splice(0).map((task) => task()));
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
});

describe("someone filling the hourly cap", () => {
  it("can't stop a member on their own network getting a code", async () => {
    const used = new Map<string, number>();
    mocks.allow.mockImplementation(async (key: string, limit: number) => { const hits = (used.get(key) ?? 0) + 1; used.set(key, hits); return hits <= limit; });
    mocks.query.mockResolvedValue([{ "?column?": 1 }]);
    const ask = (email: string, ip: string) =>
      requestCode(new Request("https://app.example/api/auth/otp", { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": ip }, body: JSON.stringify({ email, mode: "sign-in" }) }));
    // The attacker has already used the shared cap up on member emails from their own networks.
    used.set("otp-all", 200);
    for (let member = 0; member < 10; member++) {
      for (let net = 0; net < 4; net++) await ask(`member${member}@example.invalid`, `2001:db8:${net}:${member}::1`);
    }
    await Promise.all(mocks.later.splice(0).map((task) => task()));
    expect(used.get("otp-all")).toBe(240);
    mocks.send.mockClear();
    await ask("member0@example.invalid", "203.0.113.9");
    await Promise.all(mocks.later.splice(0).map((task) => task()));
    expect(mocks.send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ to: "member0@example.invalid" }));
  });
});

describe("setting a password", () => {
  const OWNER = "00000000-0000-0000-0000-000000000001";
  let db: PGlite;
  const save = (body: object, origin = "https://app.example") =>
    setPassword(new Request("https://app.example/api/account/password", { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) }));
  const signedIn = (minutesAgo: number) => { mocks.user = { id: OWNER, email: "member@example.invalid", hasPassword: false, signedInAt: Math.floor(Date.now() / 1000) - minutesAgo * 60, googleFirstName: null }; };
  const stored = async () => (await db.query<{ encrypted_password: string | null; has_password: string | null }>("select encrypted_password, raw_user_meta_data->>'has_password' as has_password from auth.users")).rows[0];
  const matches = async (password: string) => (await db.query<{ ok: boolean }>("select encrypted_password = extensions.crypt($1, encrypted_password) as ok from auth.users", [password])).rows[0].ok;
  // Supabase's own auth login, as a browser calling Supabase directly would reach the database.
  const asSupabaseAuth = async (sql: string) => {
    await db.exec("set session authorization supabase_auth_admin");
    try { await db.exec(sql); return "saved"; } catch (error) { return (error as Error).message; } finally { await db.exec("set session authorization postgres"); }
  };

  beforeEach(async () => {
    const { pgcrypto } = await import("@electric-sql/pglite/contrib/pgcrypto");
    db = new PGlite({ extensions: { pgcrypto } });
    await db.exec(`create role anon; create role authenticated; create role supabase_auth_admin;
      create schema auth; create schema extensions; create extension pgcrypto with schema extensions;
      create table auth.users (id uuid primary key, email text, encrypted_password text, raw_user_meta_data jsonb, updated_at timestamptz, last_sign_in_at timestamptz);
      grant usage on schema auth to supabase_auth_admin; grant all on auth.users to supabase_auth_admin;
      insert into auth.users (id, email, encrypted_password) values ('${OWNER}', 'member@example.invalid', 'old-hash');`);
    await db.exec(await readFile("supabase/migrations/20261203090000_password_needs_recent_sign_in.sql", "utf8"));
    mocks.query.mockImplementation(async (_s: unknown, sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows);
  });

  it("counts a sign-in as recent for 10 minutes", () => {
    expect(signedInRecently(NOW / 1000 - 9 * 60, NOW)).toBe(true);
    expect(signedInRecently(NOW / 1000 - 11 * 60, NOW)).toBe(false);
    expect(signedInRecently(0, NOW)).toBe(false);
  });

  it("saves straight away right after signing in, as a bcrypt hash Supabase can check", async () => {
    signedIn(1);
    expect(await (await save({ password: "correct horse" })).json()).toEqual({ ok: true, step: "saved" });
    const row = await stored();
    expect(row.encrypted_password).toMatch(/^\$2a\$10\$/);
    expect(row.has_password).toBe("true");
    expect(await matches("correct horse")).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("signed in a while ago, sends a code first and saves only with it", async () => {
    signedIn(3 * 60);
    expect(await (await save({ password: "correct horse" })).json()).toEqual({ ok: true, step: "code" });
    expect((await stored()).encrypted_password).toBe("old-hash");
    const code = String(mocks.send.mock.calls[0][1].text);
    expect(mocks.send.mock.calls[0][1].to).toBe("member@example.invalid");
    const wrong = code === "000000" ? "000001" : "000000";
    expect((await save({ password: "correct horse", code: wrong })).status).toBe(400);
    expect((await stored()).encrypted_password).toBe("old-hash");
    expect(await (await save({ password: "correct horse", code })).json()).toEqual({ ok: true, step: "saved" });
    expect(await matches("correct horse")).toBe(true);
    // Used once, the code is gone.
    expect((await save({ password: "another horse", code })).status).toBe(400);
    expect(await matches("correct horse")).toBe(true);
  });

  it("counts guesses sent at once, and ends the code after five", async () => {
    signedIn(3 * 60);
    await save({ password: "correct horse" });
    const code = String(mocks.send.mock.calls[0][1].text);
    const wrong = code === "000000" ? "000001" : "000000";
    await Promise.all(Array.from({ length: 9 }, () => save({ password: "correct horse", code: wrong })));
    expect(await (await save({ password: "correct horse", code })).json()).toEqual({ ok: false, text: "That code has run out. Send a new one." });
    expect((await stored()).encrypted_password).toBe("old-hash");
  });

  it("an old session left open can't use up the limit of someone who has just signed in", async () => {
    mocks.allow.mockResolvedValue(false);
    signedIn(3 * 60);
    expect((await save({ password: "correct horse" })).status).toBe(429);
    signedIn(0);
    expect(await (await save({ password: "correct horse" })).json()).toEqual({ ok: true, step: "saved" });
  });

  it("refuses another site, anyone signed out, and a password bcrypt would cut short", async () => {
    signedIn(0);
    expect((await save({ password: "correct horse" }, "https://elsewhere.example")).status).toBe(403);
    expect((await save({ password: "é".repeat(40) })).status).toBe(400);
    mocks.user = null;
    expect((await save({ password: "correct horse" })).status).toBe(401);
    expect((await stored()).encrypted_password).toBe("old-hash");
  });

  it("the database refuses every password change made through Supabase, even straight after a save", async () => {
    expect(await asSupabaseAuth(`update auth.users set encrypted_password = 'attacker-hash' where id = '${OWNER}'`)).toMatch(/needs a recent sign-in/);
    // Signing in touches the row without changing the password, and still works.
    expect(await asSupabaseAuth(`update auth.users set last_sign_in_at = now() where id = '${OWNER}'`)).toBe("saved");
    signedIn(0);
    await save({ password: "correct horse" });
    expect(await asSupabaseAuth(`update auth.users set encrypted_password = 'attacker-hash' where id = '${OWNER}'`)).toMatch(/needs a recent sign-in/);
    expect(await matches("correct horse")).toBe(true);
    expect(await db.query("select has_table_privilege('supabase_auth_admin', 'public.password_changes', 'insert') as can")).toMatchObject({ rows: [{ can: false }] });
  });

  it("the Settings page saves through Alfred's server, never straight to Supabase", async () => {
    const screen = await readFile("app/settings/settings-screen.tsx", "utf8");
    expect(screen).toMatch(/fetch\("\/api\/account\/password"/);
    expect(screen).not.toMatch(/auth\.updateUser\(\{ password/);
  });
});

