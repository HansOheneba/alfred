import { readFile } from "node:fs/promises";

import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { signedInRecently } from "@/lib/accounts/password-change";
import { INVITE_GATE_SQL, inviteGate, signUpClosed } from "@/lib/auth/invite-gate";
import { callerBucket, callerNetworkBucket, ipv6Prefix64 } from "@/lib/security/caller";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  allow: vi.fn(),
  generateLink: vi.fn(),
  updateUserById: vi.fn(),
  send: vi.fn(),
  later: [] as (() => Promise<void>)[],
  user: null as null | { id: string; email: string; hasPassword: boolean; signedInAt: number; googleFirstName: null },
}));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/env", async (actual) => ({ ...(await actual<object>()), getDatabaseSettings: () => ({ host: "db.example" }) }));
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
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fictional.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "fictional-publishable");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fictional-service-key");
  mocks.allow.mockResolvedValue(true);
  mocks.send.mockResolvedValue({ ok: true });
  mocks.generateLink.mockResolvedValue({ data: { properties: { email_otp: "481920", verification_type: "magiclink" } }, error: null });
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
    expect(await inviteGate(async () => true)).toBe("on");
    expect(await inviteGate(async () => false)).toBe("missing");
    expect(await inviteGate(async () => null)).toBe("unknown");
    expect(await inviteGate(async () => { throw new Error("down"); })).toBe("unknown");
  });

  it("finds the trigger in a real database, and notices when it's gone", async () => {
    const db = new PGlite();
    const ready = async () => (await db.query<{ ready: boolean | null }>(INVITE_GATE_SQL)).rows[0].ready;
    expect(await ready()).toBeNull();
    await db.exec("create role anon; create role authenticated; create schema auth; create table auth.users (id uuid primary key, email text);");
    expect(await ready()).toBe(false);
    await db.exec(await readFile("supabase/migrations/20261202160000_invite_only_at_the_database.sql", "utf8").then((sql) => sql.split("-- The browser reads its own profile")[0]).catch(() => ""));
    expect(await ready()).toBe(true);
    await db.exec("alter table auth.users disable trigger require_invite_for_new_user");
    expect(await ready()).toBe(false);
    await db.close();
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
    mocks.generateLink.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ data: { properties: { email_otp: "481920", verification_type: "magiclink" } }, error: null }); }));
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

describe("setting a password", () => {
  const save = (body: object, origin = "https://app.example") =>
    setPassword(new Request("https://app.example/api/account/password", { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) }));
  const store = new Map<string, { code_hash: string | null; attempts: number; expired: boolean; allowed: boolean }>();
  beforeEach(() => {
    store.clear();
    mocks.query.mockImplementation(async (_s: unknown, sql: string, params: unknown[] = []) => {
      const owner = String(params[0]);
      if (/^\s*insert into public\.password_changes/.test(sql) && params.length === 3) store.set(owner, { code_hash: String(params[1]), attempts: 0, expired: false, allowed: false });
      else if (/insert into public\.password_changes/.test(sql)) store.set(owner, { code_hash: null, attempts: 0, expired: true, allowed: true });
      else if (/select code_hash/.test(sql)) return store.has(owner) ? [store.get(owner)] : [];
      else if (/set attempts = attempts \+ 1/.test(sql)) store.get(owner)!.attempts++;
      else if (/delete from public\.password_changes/.test(sql)) store.delete(owner);
      return [];
    });
  });

  it("counts a sign-in as recent for 10 minutes", () => {
    expect(signedInRecently(NOW / 1000 - 9 * 60, NOW)).toBe(true);
    expect(signedInRecently(NOW / 1000 - 11 * 60, NOW)).toBe(false);
    expect(signedInRecently(0, NOW)).toBe(false);
  });

  it("saves straight away right after signing in", async () => {
    mocks.user = { id: "user-1", email: "member@example.invalid", hasPassword: false, signedInAt: Math.floor(Date.now() / 1000) - 60, googleFirstName: null };
    const response = await save({ password: "correct horse" });
    expect(await response.json()).toEqual({ ok: true, step: "saved" });
    expect(store.get("user-1")?.allowed).toBe(true);
    expect(mocks.updateUserById).toHaveBeenCalledWith("user-1", { password: "correct horse", user_metadata: { has_password: true } });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("signed in a while ago, sends a code first and saves only with it", async () => {
    mocks.user = { id: "user-1", email: "member@example.invalid", hasPassword: true, signedInAt: Math.floor(Date.now() / 1000) - 3 * 60 * 60, googleFirstName: null };
    expect(await (await save({ password: "correct horse" })).json()).toEqual({ ok: true, step: "code" });
    expect(mocks.updateUserById).not.toHaveBeenCalled();
    const code = String(mocks.send.mock.calls[0][1].text);
    expect(mocks.send.mock.calls[0][1].to).toBe("member@example.invalid");
    const wrong = code === "000000" ? "000001" : "000000";
    expect((await save({ password: "correct horse", code: wrong })).status).toBe(400);
    expect(mocks.updateUserById).not.toHaveBeenCalled();
    expect(await (await save({ password: "correct horse", code })).json()).toEqual({ ok: true, step: "saved" });
    expect(mocks.updateUserById).toHaveBeenCalledTimes(1);
  });

  it("closes the database's window again when Supabase refuses the password", async () => {
    mocks.user = { id: "user-1", email: "member@example.invalid", hasPassword: false, signedInAt: Math.floor(Date.now() / 1000), googleFirstName: null };
    mocks.updateUserById.mockResolvedValue({ data: null, error: { message: "Password is too weak" } });
    const response = await save({ password: "password" });
    expect(response.status).toBe(400);
    expect(store.has("user-1")).toBe(false);
  });

  it("refuses another site, and anyone signed out", async () => {
    mocks.user = { id: "user-1", email: "member@example.invalid", hasPassword: false, signedInAt: Math.floor(Date.now() / 1000), googleFirstName: null };
    expect((await save({ password: "correct horse" }, "https://elsewhere.example")).status).toBe(403);
    mocks.user = null;
    expect((await save({ password: "correct horse" })).status).toBe(401);
  });

  it("the Settings page saves through Alfred's server, never straight to Supabase", async () => {
    const screen = await readFile("app/settings/settings-screen.tsx", "utf8");
    expect(screen).toMatch(/fetch\("\/api\/account\/password"/);
    expect(screen).not.toMatch(/auth\.updateUser\(\{ password/);
  });
});

describe("the database refuses a password change that didn't pass the server's check", () => {
  it("as Supabase's auth login, without and with the server's window", async () => {
    const db = new PGlite();
    await db.exec(`create schema auth;
      create table auth.users (id uuid primary key, email text, encrypted_password text, last_sign_in_at timestamptz);
      create role supabase_auth_admin; create role anon; create role authenticated;
      grant usage on schema auth, public to supabase_auth_admin;
      grant select, insert, update on auth.users to supabase_auth_admin;
      insert into auth.users values ('00000000-0000-0000-0000-000000000001', 'member@example.invalid', 'old-hash', null);`);
    await db.exec(await readFile("supabase/migrations/20261203090000_password_needs_recent_sign_in.sql", "utf8"));
    const asAuth = async (sql: string) => {
      await db.exec("set session authorization supabase_auth_admin");
      try { await db.exec(sql); return "ok"; } catch (error) { return error instanceof Error ? error.message : "failed"; } finally { await db.exec("set session authorization postgres"); }
    };
    const change = "update auth.users set encrypted_password = 'new-hash' where email = 'member@example.invalid'";
    expect(await asAuth(change)).toMatch(/needs a recent sign-in/);
    // Signing in touches the row without changing the password, and still works.
    expect(await asAuth("update auth.users set last_sign_in_at = now() where email = 'member@example.invalid'")).toBe("ok");
    await db.exec("insert into public.password_changes (owner_id, allowed_until) values ('00000000-0000-0000-0000-000000000001', now() + interval '1 minute')");
    expect(await asAuth(change)).toBe("ok");
    // The window is used up by that one save.
    expect(await asAuth("update auth.users set encrypted_password = 'third-hash' where email = 'member@example.invalid'")).toMatch(/needs a recent sign-in/);
    await db.exec("insert into public.password_changes (owner_id, allowed_until) values ('00000000-0000-0000-0000-000000000001', now() - interval '1 second')");
    expect(await asAuth("update auth.users set encrypted_password = 'late-hash' where email = 'member@example.invalid'")).toMatch(/needs a recent sign-in/);
    expect((await db.query<{ encrypted_password: string }>("select encrypted_password from auth.users")).rows[0].encrypted_password).toBe("new-hash");
    // The browser's logins can't read or write the window table.
    expect(await db.query("select has_table_privilege('supabase_auth_admin', 'public.password_changes', 'insert') as can")).toMatchObject({ rows: [{ can: false }] });
    await db.close();
  });
});
