import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  allow: vi.fn(),
  settings: vi.fn(),
  after: vi.fn(),
}));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: mocks.settings }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/security/db-rate-limit", () => ({
  DbRateLimiter: class { allow = mocks.allow; },
}));

import { POST } from "@/app/api/waitlist/route";
import { emailWaitlistJoin, WAITING_LIST } from "@/lib/waitlist/email";
import { FIND_BY_TOKEN, INVITED_FROM_WAITLIST, isInviteToken, MARK_ACCOUNT_CREATED, MARK_INVITED } from "@/lib/waitlist/invite";
import { migratedDatabase } from "./backoffice-db";
import { INSERT_WAITLIST_EMAIL, joinWaitlist, normaliseWaitlistEmail, WAITLIST_EMAIL_ERROR } from "@/lib/waitlist/join";

const TOKEN = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const post = (body: unknown, ip = "203.0.113.7") =>
  new Request("https://alfred.example/api/waitlist", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.settings.mockReturnValue({ host: "db.example" });
  mocks.allow.mockResolvedValue(true);
  mocks.query.mockResolvedValue([{ invite_token: TOKEN }]);
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("RESEND_FROM_EMAIL", "");
  vi.stubEnv("FEEDBACK_EMAIL_TO", "");
});

describe("waitlist alert", () => {
  const turnOnEmail = () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "alfred@example.com");
    vi.stubEnv("FEEDBACK_EMAIL_TO", "team@example.com, other@example.com");
  };

  const OTHER = "c".repeat(64);
  const rows = [
    { email: "sam@gmail.com", invite_token: TOKEN, created_at: "2026-12-02T10:05:00Z", total: 2 },
    { email: "ama@example.com", invite_token: OTHER, created_at: "2026-11-30T09:00:00Z", total: 2 },
  ];

  it("sends no more emails once the day's ceiling is reached, but still adds the person", async () => {
    turnOnEmail();
    const response = await POST(post({ email: "Sam@Gmail.com" }));
    expect(await response.json()).toEqual({ ok: true });
    mocks.allow.mockResolvedValue(false);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    await mocks.after.mock.calls[0][0]();
    await mocks.after.mock.calls[1][0]();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocks.allow.mock.calls.map(([bucket]) => bucket)).toEqual(expect.arrayContaining(["waitlist-confirmations", "waitlist-team-alerts"]));
    fetchSpy.mockRestore();
  });

  it("emails the team everyone still waiting, each with their own Let them in", async () => {
    turnOnEmail();
    const response = await POST(post({ email: "Sam@Gmail.com" }));
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.after).toHaveBeenCalledTimes(2);

    mocks.query.mockResolvedValueOnce(rows);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    await mocks.after.mock.calls[1][0]();
    expect(mocks.query).toHaveBeenLastCalledWith({ host: "db.example" }, WAITING_LIST, []);
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.to).toEqual(["team@example.com", "other@example.com"]);
    expect(body.reply_to).toBe("sam@gmail.com");
    expect(body.subject).toBe("Waitlist: sam@gmail.com joined");
    expect(body.html).toContain("2 people waiting");
    expect(body.html).toContain("Just joined");
    expect(body.html).toContain("ama@example.com");
    expect(body.html).toContain("Joined 30 Nov");
    expect(body.html).toContain(`href="https://app.alfred.designtechie.com/invite/${TOKEN}"`);
    expect(body.html).toContain(`href="https://app.alfred.designtechie.com/invite/${OTHER}"`);
    expect(body.text).toContain(`Let them in: https://app.alfred.designtechie.com/invite/${TOKEN}`);
    expect(body.text).toContain(`ama@example.com (joined 30 Nov)\nLet them in: https://app.alfred.designtechie.com/invite/${OTHER}`);
    fetchSpy.mockRestore();
  });

  it("emails the person that they're on the list", async () => {
    turnOnEmail();
    await POST(post({ email: "Sam@Gmail.com" }));
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    await mocks.after.mock.calls[0][0]();
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.to).toEqual(["sam@gmail.com"]);
    expect(body.subject).toBe("You’re on the Alfred waitlist");
    expect(body.text).toContain("We’ll email you at sam@gmail.com when your spot is ready.");
    expect(body.html).toContain("You’re on the list");
    expect(body.html).toContain("sam@gmail.com");
    expect(body.reply_to).toBeUndefined();
    fetchSpy.mockRestore();
  });

  it("still tells the person when the team list isn't set", async () => {
    turnOnEmail();
    vi.stubEnv("FEEDBACK_EMAIL_TO", "");
    await POST(post({ email: "sam@gmail.com" }));
    expect(mocks.after).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for someone already on the list", async () => {
    turnOnEmail();
    mocks.query.mockResolvedValueOnce([]);
    const response = await POST(post({ email: "sam@gmail.com" }));
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("sends nothing when email isn't set up", async () => {
    await POST(post({ email: "sam@gmail.com" }));
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("still sends the new person when the list can't be read", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const result = await emailWaitlistJoin({ apiKey: "k", from: "Alfred <a@example.com>" }, ["team@example.com"], { email: "sam@gmail.com", token: TOKEN, joinedAt: new Date("2026-12-02T10:05:00Z") }, null, fetcher);
    expect(result.ok).toBe(true);
    const body = JSON.parse(String(fetcher.mock.calls[0][1].body));
    expect(body.text).toContain("Joined: 2026-12-02 10:05 UTC");
    expect(body.text).not.toContain("waiting");
    expect(body.html).toContain(`href="https://app.alfred.designtechie.com/invite/${TOKEN}"`);
  });

  it("says how many more when the list is cut short, and escapes addresses", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    await emailWaitlistJoin({ apiKey: "k", from: "Alfred <a@example.com>" }, ["team@example.com"], { email: "a<b>@x.com", token: TOKEN, joinedAt: new Date() }, [{ email: "a<b>@x.com", invite_token: TOKEN, created_at: new Date(), total: 60 }], fetcher);
    const body = JSON.parse(String(fetcher.mock.calls[0][1].body));
    expect(body.html).not.toContain("a<b>@x.com");
    expect(body.html).toContain("60 people waiting");
    expect(body.html).toMatch(/and (<!-- -->)?59(<!-- -->)? more/);
  });

  it("lists only people not yet invited, newest first", () => {
    expect(WAITING_LIST).toMatch(/where invited_at is null/);
    expect(WAITING_LIST).toMatch(/order by created_at desc limit 50/);
  });
});

describe("waitlist email", () => {
  it("keeps full addresses in lower case and trims them", () => {
    expect(normaliseWaitlistEmail("  Sam@Gmail.com ")).toBe("sam@gmail.com");
    expect(normaliseWaitlistEmail("ama.owusu+beta@mail.co.uk")).toBe("ama.owusu+beta@mail.co.uk");
  });

  it("turns away addresses that aren't complete", () => {
    for (const value of ["", "sam", "sam@gmail", "sam@gmail.", "sam @gmail.com", "@gmail.com", "sam@gmail.c", 42, null, undefined]) {
      expect(normaliseWaitlistEmail(value)).toBeNull();
    }
    expect(normaliseWaitlistEmail(`${"a".repeat(320)}@gmail.com`)).toBeNull();
  });

  it("says joined for a new email and already for a repeat", async () => {
    await expect(joinWaitlist("sam@gmail.com", async () => TOKEN)).resolves.toEqual({ status: "joined", token: TOKEN });
    await expect(joinWaitlist("sam@gmail.com", async () => null)).resolves.toEqual({ status: "already" });
  });
});

describe("POST /api/waitlist", () => {
  it("saves a new email", async () => {
    const response = await POST(post({ email: " Sam@Gmail.com " }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ ok: true });
    expect(JSON.stringify(body)).not.toContain(TOKEN);
    expect(mocks.query).toHaveBeenCalledWith({ host: "db.example" }, INSERT_WAITLIST_EMAIL, ["sam@gmail.com"]);
  });

  it("tells someone already on the list", async () => {
    mocks.query.mockResolvedValue([]);
    const response = await POST(post({ email: "sam@gmail.com" }));
    expect(await response.json()).toEqual({ ok: true });
  });

  it("rejects an incomplete email without touching the database", async () => {
    for (const body of [{ email: "sam@gmail" }, {}, "not json"]) {
      const response = await POST(post(body));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ ok: false, text: WAITLIST_EMAIL_ERROR });
    }
    expect(mocks.allow).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("slows down repeated tries from one address", async () => {
    mocks.allow.mockResolvedValue(false);
    const response = await POST(post({ email: "sam@gmail.com" }));
    expect(response.status).toBe(429);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("keeps raw addresses out of the rate-limit key", async () => {
    await POST(post({ email: "sam@gmail.com" }, "203.0.113.7"));
    const bucket = mocks.allow.mock.calls[0][0] as string;
    expect(bucket).toMatch(/^waitlist:[0-9a-f]{16}$/);
    expect(bucket).not.toContain("203.0.113.7");
  });

  it("joins from the form itself when the page's code isn't running, and lands on the joined page", async () => {
    const form = (email: string) => new Request("https://alfred.example/api/waitlist", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "203.0.113.7" },
      body: new URLSearchParams({ email }).toString(),
    });
    const joined = await POST(form(" Sam@Gmail.com "));
    expect(joined.status).toBe(303);
    expect(joined.headers.get("location")).toBe("https://alfred.example/joined");
    expect(mocks.query).toHaveBeenCalledWith({ host: "db.example" }, INSERT_WAITLIST_EMAIL, ["sam@gmail.com"]);

    const wrong = await POST(form("sam@gmail"));
    expect(wrong.headers.get("location")).toBe("https://alfred.example/joined/email");
    mocks.allow.mockResolvedValue(false);
    expect((await POST(form("sam@gmail.com"))).headers.get("location")).toBe("https://alfred.example/joined/busy");
  });

  it("asks to try again when the database fails, without leaking the error", async () => {
    mocks.query.mockRejectedValue(new Error("connection refused at db.internal"));
    const response = await POST(post({ email: "sam@gmail.com" }));
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(JSON.stringify(body)).not.toContain("db.internal");
  });
});

// Optional local SQL engine. No application configuration or live database is loaded.
const modulePath = process.env.ALFRED_PGLITE_MODULE ?? resolve("node_modules/@electric-sql/pglite/dist/index.js");
interface Database { exec(sql: string): Promise<unknown>; query<T = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> }

describe.skipIf(!existsSync(modulePath))("waitlist table on an ephemeral PostgreSQL", () => {
  let db: Database;
  beforeAll(async () => {
    db = await migratedDatabase();
  }, 60_000);
  afterAll(async () => { await db?.close(); });

  it("stores an email once", async () => {
    const first = (await db.query<{ invite_token: string }>(INSERT_WAITLIST_EMAIL, ["sam@gmail.com"])).rows;
    expect(first).toHaveLength(1);
    expect(isInviteToken(first[0].invite_token)).toBe(true);
    expect((await db.query(INSERT_WAITLIST_EMAIL, ["sam@gmail.com"])).rows).toHaveLength(0);
    expect((await db.query("select count(*)::int as n from public.waitlist")).rows[0]).toEqual({ n: 1 });
  });

  it("refuses mixed-case emails, so lookups stay exact", async () => {
    await expect(db.query(INSERT_WAITLIST_EMAIL, ["Sam@Gmail.com"])).rejects.toThrow();
  });

  it("gives each email its own link, invites once, and keeps the row after sign-up", async () => {
    const [ama] = (await db.query<{ invite_token: string }>(INSERT_WAITLIST_EMAIL, ["ama@example.com"])).rows;
    const [kofi] = (await db.query<{ invite_token: string }>(INSERT_WAITLIST_EMAIL, ["kofi@example.com"])).rows;
    expect(ama.invite_token).not.toBe(kofi.invite_token);
    expect((await db.query(INVITED_FROM_WAITLIST, ["ama@example.com"])).rows).toHaveLength(0);
    expect((await db.query(FIND_BY_TOKEN, [ama.invite_token])).rows[0]).toMatchObject({ email: "ama@example.com", invited_at: null });

    expect((await db.query(MARK_INVITED, [ama.invite_token])).rows).toEqual([{ email: "ama@example.com" }]);
    expect((await db.query(MARK_INVITED, [ama.invite_token])).rows).toEqual([]);
    expect((await db.query(INVITED_FROM_WAITLIST, ["ama@example.com"])).rows).toHaveLength(1);
    expect((await db.query(INVITED_FROM_WAITLIST, ["kofi@example.com"])).rows).toHaveLength(0);

    await db.query(MARK_ACCOUNT_CREATED, ["ama@example.com"]);
    const [joined] = (await db.query<{ email: string; invited_at: Date | null; account_created_at: Date | null }>("select email, invited_at, account_created_at from public.waitlist where email = 'ama@example.com'")).rows;
    expect(joined.invited_at).not.toBeNull();
    expect(joined.account_created_at).not.toBeNull();
    // Signing in again later keeps the first time they joined.
    const first = joined.account_created_at;
    await db.query(MARK_ACCOUNT_CREATED, ["ama@example.com"]);
    expect((await db.query<{ account_created_at: Date }>("select account_created_at from public.waitlist where email = 'ama@example.com'")).rows[0].account_created_at).toEqual(first);
  });

  it("lists who is still waiting, newest first, with the total", async () => {
    await db.exec("delete from public.waitlist");
    await db.query("insert into public.waitlist (email, created_at) values ('old@example.com', now() - interval '2 days'), ('new@example.com', now()), ('in@example.com', now() - interval '1 day')");
    await db.query("update public.waitlist set invited_at = now() where email = 'in@example.com'");
    const rows = (await db.query<{ email: string; total: number }>(WAITING_LIST)).rows;
    expect(rows.map((row) => row.email)).toEqual(["new@example.com", "old@example.com"]);
    expect(rows.every((row) => row.total === 2)).toBe(true);
  });

  it("gives the browser roles no access", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await expect(db.query("select * from public.waitlist")).rejects.toThrow();
      await expect(db.query(INSERT_WAITLIST_EMAIL, ["new@gmail.com"])).rejects.toThrow();
      await db.exec("reset role");
    }
  });
});
