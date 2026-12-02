import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
import { buildWaitlistEmail, emailWaitlistJoin } from "@/lib/waitlist/email";
import { INSERT_WAITLIST_EMAIL, joinWaitlist, normaliseWaitlistEmail, WAITLIST_EMAIL_ERROR } from "@/lib/waitlist/join";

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
  mocks.query.mockResolvedValue([{ email: "sam@gmail.com" }]);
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

  it("emails the team when someone new joins, with how many are waiting", async () => {
    turnOnEmail();
    const response = await POST(post({ email: "Sam@Gmail.com" }));
    expect(await response.json()).toEqual({ ok: true, status: "joined" });
    expect(mocks.after).toHaveBeenCalledTimes(1);

    mocks.query.mockResolvedValueOnce([{ count: 12 }]);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    await mocks.after.mock.calls[0][0]();
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.to).toEqual(["team@example.com", "other@example.com"]);
    expect(body.reply_to).toBe("sam@gmail.com");
    expect(body.subject).toBe("Waitlist: sam@gmail.com joined");
    expect(body.text).toContain("12 people on the waitlist");
    fetchSpy.mockRestore();
  });

  it("sends nothing for someone already on the list", async () => {
    turnOnEmail();
    mocks.query.mockResolvedValueOnce([]);
    const response = await POST(post({ email: "sam@gmail.com" }));
    expect(await response.json()).toEqual({ ok: true, status: "already" });
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("sends nothing when email isn't set up", async () => {
    await POST(post({ email: "sam@gmail.com" }));
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("still sends when the count can't be read", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const result = await emailWaitlistJoin({ apiKey: "k", from: "Alfred <a@example.com>" }, ["team@example.com"], { email: "sam@gmail.com", joinedAt: new Date("2026-12-02T10:05:00Z"), waiting: null }, fetcher);
    expect(result.ok).toBe(true);
    const body = JSON.parse(String(fetcher.mock.calls[0][1].body));
    expect(body.text).toContain("Joined: 2026-12-02 10:05 UTC");
    expect(body.text).not.toContain("on the waitlist");
  });

  it("escapes the address in the html", () => {
    const { html } = buildWaitlistEmail({ email: "a<b>@x.com", joinedAt: new Date(), waiting: 1 });
    expect(html).toContain("a&#60;b&#62;@x.com");
    expect(html).toContain("1 person on the waitlist");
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
    await expect(joinWaitlist("sam@gmail.com", async () => true)).resolves.toEqual({ status: "joined" });
    await expect(joinWaitlist("sam@gmail.com", async () => false)).resolves.toEqual({ status: "already" });
  });
});

describe("POST /api/waitlist", () => {
  it("saves a new email", async () => {
    const response = await POST(post({ email: " Sam@Gmail.com " }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "joined" });
    expect(mocks.query).toHaveBeenCalledWith({ host: "db.example" }, INSERT_WAITLIST_EMAIL, ["sam@gmail.com"]);
  });

  it("tells someone already on the list", async () => {
    mocks.query.mockResolvedValue([]);
    const response = await POST(post({ email: "sam@gmail.com" }));
    expect(await response.json()).toEqual({ ok: true, status: "already" });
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
    expect(bucket).toMatch(/^waitlist:[0-9a-f]{4}$/);
    expect(bucket).not.toContain("203.0.113.7");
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
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(modulePath).href) as { PGlite: new () => Database };
    db = new PGlite();
    await db.exec("create role anon; create role authenticated;");
    await db.exec(readFileSync(resolve("supabase/migrations/20261202120000_waitlist.sql"), "utf8"));
  }, 30_000);
  afterAll(async () => { await db?.close(); });

  it("stores an email once", async () => {
    expect((await db.query(INSERT_WAITLIST_EMAIL, ["sam@gmail.com"])).rows).toHaveLength(1);
    expect((await db.query(INSERT_WAITLIST_EMAIL, ["sam@gmail.com"])).rows).toHaveLength(0);
    expect((await db.query("select count(*)::int as n from public.waitlist")).rows[0]).toEqual({ n: 1 });
  });

  it("refuses mixed-case emails, so lookups stay exact", async () => {
    await expect(db.query(INSERT_WAITLIST_EMAIL, ["Sam@Gmail.com"])).rejects.toThrow();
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
