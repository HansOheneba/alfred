import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import type { GenerateLinkParams } from "@supabase/auth-js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), generateLink: vi.fn(), send: vi.fn(), later: [] as (() => Promise<void>)[] }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/env", async (actual) => ({ ...(await actual<object>()), getDatabaseSettings: () => ({ host: "db.example" }) }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("next/server", async (actual) => ({ ...(await actual<object>()), connection: async () => undefined, after: (task: () => Promise<void>) => { mocks.later.push(task); } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { admin: { generateLink: mocks.generateLink } } }) }));
vi.mock("@/lib/email/resend", async (actual) => ({
  ...(await actual<object>()),
  readResendConfig: () => ({ apiKey: "fictional", from: "alfred@example.invalid" }),
  otpEmail: async (code: string) => ({ subject: "Your code", html: code, text: code }),
  sendResendEmail: mocks.send,
}));

import { POST as requestCode } from "@/app/api/auth/otp/route";
import { GET as health } from "@/app/api/health/route";
import { AuthForm } from "@/app/auth-form";
import { BetaSite } from "@/app/beta/site";

const CODE = "481920";
const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, "utf8");
let db: PGlite;

async function asSupabaseAuth(sql: string, params: unknown[]): Promise<string | null> {
  await db.exec("set session authorization supabase_auth_admin");
  try { await db.query(sql, params); return null; } catch (error) { return (error as Error).message; } finally { await db.exec("set session authorization postgres"); }
}
const createUser = (email: string, name = "") =>
  asSupabaseAuth("insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), $1, $2)", [email, JSON.stringify({ preferred_name: name })]);

async function supabaseLink(params: GenerateLinkParams) {
  const email = (params as { email: string }).email;
  const [user] = (await db.query<{ confirmed: boolean }>("select email_confirmed_at is not null as confirmed from auth.users where email = $1", [email])).rows;
  if (params.type === "signup" && user?.confirmed) return { data: null, error: { message: "A user with this email address has already been registered" } };
  const data = params.type === "signup" ? (params.options?.data as { preferred_name?: string } | undefined) : undefined;
  const refused = user ? null : await createUser(email, data?.preferred_name);
  if (refused) return { data: null, error: { message: refused } };
  return { data: { properties: { email_otp: CODE, verification_type: params.type === "signup" ? "signup" : "magiclink" }, user: {} }, error: null };
}

let device = 0;
async function ask(body: Record<string, unknown>, ip = `203.0.113.${++device % 250}`) {
  const response = await requestCode(new Request("https://app.example/api/auth/otp", { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": ip }, body: JSON.stringify(body) }));
  const lookedUpFirst = mocks.query.mock.calls.some(([, sql]) => /auth\.users/.test(String(sql)));
  for (const task of mocks.later.splice(0)) await task();
  mocks.query.mockClear();
  return { status: response.status, body: await response.json(), lookedUpFirst };
}
const sentTo = () => mocks.send.mock.calls.map(([, message]) => (message as { to: string }).to);
const names = async () => Object.fromEntries((await db.query<{ email: string; name: string }>("select u.email, p.preferred_name as name from auth.users u join public.profiles p on p.id = u.id")).rows.map((row) => [row.email, row.name]));
const member = async (email: string) => db.query("insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (gen_random_uuid(), $1, now(), '{\"preferred_name\":\"Ama\"}')", [email]);

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv("ALFRED_OPEN_SIGN_UP", "on");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fictional.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "fictional-publishable");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fictional-service-key");
  mocks.later.length = 0;
  mocks.send.mockResolvedValue({ ok: true });
  mocks.generateLink.mockImplementation(supabaseLink);
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role supabase_auth_admin;
    create schema auth;
    create table auth.users (id uuid primary key, email text unique, email_confirmed_at timestamptz, created_at timestamptz default now(), raw_user_meta_data jsonb);
    grant usage on schema auth to supabase_auth_admin; grant all on auth.users to supabase_auth_admin;
    create table public.profiles (id uuid primary key, preferred_name text not null default '');
    create table public.telegram_accounts (owner_id uuid primary key);
    create table public.conversations (owner_id uuid primary key);
    create table public.reminder_preferences (owner_id uuid primary key);
    create table public.waitlist (email text primary key, invited_at timestamptz, account_created_at timestamptz);
    create table public.api_rate_limits (bucket text primary key, window_start timestamptz not null, hits integer not null, updated_at timestamptz not null default now());`);
  await db.exec(migration("20261203120000_terms_acceptance"));
  await db.exec(migration("20261203170000_waitlist_joined"));
  await db.exec("create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();");
  await db.exec(migration("20261202160000_invite_only_at_the_database").split("-- The browser reads its own profile")[0]);
  await db.exec(migration("20261229120000_open_sign_up"));
  mocks.query.mockImplementation(async (_s: unknown, sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows);
});
afterEach(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); await db.close(); });

describe("with sign-up open", () => {
  it("makes an account for anyone, with the name they typed", async () => {
    expect(await ask({ mode: "sign-up", email: "Ama.Mensah@example.com", name: "  Ama   Mensah " })).toMatchObject({ status: 200, body: { ok: true } });
    expect(sentTo()).toEqual(["ama.mensah@example.com"]);
    expect(await names()).toEqual({ "ama.mensah@example.com": "Ama Mensah" });
  });

  it("works without a name, as the website and older apps ask", async () => {
    expect((await ask({ mode: "sign-up", email: "kofi@example.com" })).status).toBe(200);
    expect(await names()).toEqual({ "kofi@example.com": "" });
  });

  it("answers the same for an email that already has an account, before looking it up, and emails it a code to sign in", async () => {
    await member("ama@example.com");
    const taken = await ask({ mode: "sign-up", email: "ama@example.com", name: "Someone Else" });
    const fresh = await ask({ mode: "sign-up", email: "new@example.com", name: "Someone Else" });
    expect(taken).toEqual(fresh);
    expect(taken).toEqual({ status: 200, body: { ok: true }, lookedUpFirst: false });
    expect(sentTo()).toEqual(["ama@example.com", "new@example.com"]);
    expect((await names())["ama@example.com"]).toBe("Ama");
  });

  it("doesn't let a second request rename an account waiting for its email", async () => {
    await ask({ mode: "sign-up", email: "ama@example.com", name: "Ama" });
    await ask({ mode: "sign-up", email: "ama@example.com", name: "Someone Else" });
    expect(await names()).toEqual({ "ama@example.com": "Ama" });
    expect(await ask({ mode: "sign-up", email: "ama@example.com", name: "a".repeat(81) })).toMatchObject({ status: 400, body: { text: "Use a shorter name." } });
  });

  it("still refuses accounts made by calling Supabase directly", async () => {
    expect(await createUser("bot@example.com")).toMatch(/invite-only/);
    await ask({ mode: "sign-up", email: "ama@example.com" });
    expect(await createUser("bot@example.com")).toMatch(/invite-only/);
  });

  it("leaves a ticket that works once and runs out", async () => {
    mocks.generateLink.mockResolvedValue({ data: null, error: { message: "Supabase is down" } });
    await ask({ mode: "sign-up", email: "ama@example.com" });
    expect(await createUser("ama@example.com")).toBeNull();
    await db.exec("delete from auth.users");
    expect(await createUser("ama@example.com")).toMatch(/invite-only/);
    await ask({ mode: "sign-up", email: "ama@example.com" });
    await db.exec("update public.sign_up_tickets set expires_at = now() - interval '1 second'");
    expect(await createUser("ama@example.com")).toMatch(/invite-only/);
  });

  it("keeps strangers inside the hourly cap, even once their unconfirmed account exists, while members still get codes", async () => {
    await member("member@example.com");
    await ask({ mode: "sign-up", email: "stranger@example.com" });
    await db.exec("update public.api_rate_limits set hits = 200 where bucket = 'otp-all'");
    mocks.send.mockClear();
    await ask({ mode: "sign-up", email: "another@example.com" });
    await ask({ mode: "sign-up", email: "stranger@example.com" });
    await ask({ mode: "sign-in", email: "stranger@example.com" });
    expect(sentTo()).toEqual([]);
    await ask({ mode: "sign-in", email: "member@example.com" });
    expect(sentTo()).toEqual(["member@example.com"]);
  });

  it("does not make an account from a sign-in or a password reset", async () => {
    await ask({ mode: "sign-in", email: "stranger@example.com" });
    await ask({ mode: "reset", email: "stranger@example.com" });
    expect(sentTo()).toEqual([]);
    expect(await names()).toEqual({});
  });

  it("sends no code to someone who never confirmed their email while it was open", async () => {
    vi.stubEnv("ALFRED_OPEN_SIGN_UP", "on");
    await ask({ mode: "sign-up", email: "waiting@example.com" });
    vi.stubEnv("ALFRED_OPEN_SIGN_UP", "");
    mocks.send.mockClear();
    await member("ama@example.com");
    expect((await ask({ mode: "sign-in", email: "waiting@example.com" })).status).toBe(200);
    await ask({ mode: "sign-in", email: "ama@example.com" });
    expect(sentTo()).toEqual(["ama@example.com"]);
  });

  it("sends the website's visitors to sign up instead of the waitlist", () => {
    const html = renderToStaticMarkup(createElement(BetaSite, { member: false }));
    expect(html).toContain("/signup");
    expect(html).not.toMatch(/waitlist|invite|Join the beta/i);
  });
});

describe("with the setting off, unset or misspelt", () => {
  it.each(["", "off", "true"])("(%s) refuses a stranger on the site and in the database, and still lets invited people in", async (value) => {
    vi.stubEnv("ALFRED_OPEN_SIGN_UP", value);
    await db.exec("insert into public.waitlist (email, invited_at) values ('invited@example.com', now())");
    expect((await ask({ mode: "sign-up", email: "stranger@example.com", name: "Kojo" })).status).toBe(403);
    expect(await createUser("stranger@example.com")).toMatch(/invite-only/);
    expect((await db.query("select * from public.sign_up_tickets")).rows).toEqual([]);
    expect((await ask({ mode: "sign-up", email: "invited@example.com", name: "Esi" })).status).toBe(200);
    expect(await names()).toEqual({ "invited@example.com": "Esi" });
  });

  it("shows the waitlist", () => {
    vi.stubEnv("ALFRED_OPEN_SIGN_UP", "");
    expect(renderToStaticMarkup(createElement(BetaSite, { member: false }))).toContain("Join the waitlist");
  });
});

describe("with the setting on before the database is ready", () => {
  it("stays closed on the site, and the health check says why", async () => {
    vi.stubEnv("CRON_SECRET", "fictional-cron");
    vi.stubGlobal("fetch", async () => Response.json({ disable_signup: true }));
    const check = async () => {
      mocks.query.mockImplementation(async (_s: unknown, sql: string, params: unknown[] = []) => (/sign_up_tickets|waitlist|api_rate_limits/.test(sql) ? (await db.query(sql, params)).rows : [{ ready: true }]));
      const response = await health(new Request("https://app.example/api/health", { headers: { authorization: "Bearer fictional-cron" } }));
      return [response.status, (await response.json()).checks.openSignUp];
    };
    expect(await check()).toEqual([200, "on"]);
    await db.exec("drop table public.sign_up_tickets");
    expect(await check()).toEqual([503, "missing"]);
    expect((await ask({ mode: "sign-up", email: "stranger@example.com" })).status).toBe(403);
    vi.stubEnv("ALFRED_OPEN_SIGN_UP", "");
    expect(await check()).toEqual([200, "closed"]);
  });
});

describe("forgetting a password", () => {
  it("emails a code to an account, and gives everyone the same answer", async () => {
    await member("ama@example.com");
    const known = await ask({ mode: "reset", email: "ama@example.com" });
    const unknown = await ask({ mode: "reset", email: "nobody@example.com" });
    expect(known).toEqual(unknown);
    expect(known).toEqual({ status: 200, body: { ok: true }, lookedUpFirst: false });
    expect(sentTo()).toEqual(["ama@example.com"]);
    expect(mocks.generateLink).toHaveBeenCalledExactlyOnceWith({ type: "magiclink", email: "ama@example.com" });
  });

  it("asks for the new password on the website once the code is checked", () => {
    const markup = renderToStaticMarkup(createElement(AuthForm, { mode: "sign-in", preview: { screen: "new-password", email: "ama@example.com", code: "" } }));
    expect(markup).toContain("Set a new password");
    expect(markup).toContain('autoComplete="new-password"');
    expect(markup).toContain("Save password");
  });
});
