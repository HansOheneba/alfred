import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  allow: vi.fn(),
  requireOwner: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  from: vi.fn(),
  createClient: vi.fn(),
  after: vi.fn(),
  authUser: vi.fn(),
}));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/security/db-rate-limit", () => ({ DbRateLimiter: class { allow = mocks.allow; } }));
vi.mock("@/lib/web/api", () => ({ requireOwner: mocks.requireOwner }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/lib/supabase/session", () => ({ getAuthUser: mocks.authUser }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/app/settings/actions", () => ({ setHomeScreen: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: vi.fn() }));
vi.mock("@/app/components/app-shell", () => ({ useAppearanceChoice: () => ["system", vi.fn()] }));
vi.mock("@/app/settings/device-notifications", () => ({ useDeviceNotifications: () => ({ on: false, checked: false, busy: true, error: "", toggle: vi.fn() }) }));

import { POST } from "@/app/api/feedback/route";
import { FeedbackPage, SettingsScreen } from "@/app/settings/settings-screen";
import type { AccountSettings } from "@/lib/accounts/settings-store";
import { buildFeedbackEmail, emailFeedback, readFeedbackRecipients, type FeedbackEmail } from "@/lib/feedback/email";
import {
  FEEDBACK_BAD_IMAGE,
  FEEDBACK_EMPTY,
  FEEDBACK_TOO_LONG,
  FEEDBACK_TOO_MANY,
  feedbackParams,
  INSERT_FEEDBACK,
  isJpeg,
  MAX_SCREENSHOT_BYTES,
  readFeedbackForm,
  sendFeedback,
  type FeedbackDeps,
} from "@/lib/feedback/send";

const DB = { host: "db.example" };
const jpeg = (size = 64) => { const bytes = new Uint8Array(size); bytes.set([0xff, 0xd8, 0xff, 0xe0]); return bytes; };
const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function form(fields: { kind?: string; body?: string; shots?: Uint8Array[] }) {
  const data = new FormData();
  if (fields.kind !== undefined) data.set("kind", fields.kind);
  if (fields.body !== undefined) data.set("body", fields.body);
  for (const shot of fields.shots ?? []) data.append("screenshot", new Blob([shot as BlobPart], { type: "image/jpeg" }), "shot.jpg");
  return data;
}

function post(data: FormData, headers: Record<string, string> = {}) {
  return new Request("https://alfred.example/api/feedback", {
    method: "POST",
    headers: { origin: "https://alfred.example", "user-agent": "Mozilla/5.0 (iPhone) Safari", ...headers },
    body: data,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("RESEND_FROM_EMAIL", "");
  vi.stubEnv("FEEDBACK_EMAIL_TO", "");
  mocks.requireOwner.mockResolvedValue({ profile: { profileId: OWNER, preferredName: "Ama" }, settings: { supabase: DB } });
  mocks.authUser.mockResolvedValue({ id: OWNER, email: "ama@example.com" });
  mocks.allow.mockResolvedValue(true);
  mocks.query.mockResolvedValue([]);
  mocks.upload.mockResolvedValue({ data: {}, error: null });
  mocks.remove.mockResolvedValue({ data: [], error: null });
  mocks.from.mockReturnValue({ upload: mocks.upload, remove: mocks.remove });
  mocks.createClient.mockReturnValue({ storage: { from: mocks.from } });
});

describe("reading the feedback form", () => {
  it("takes the text, a known choice and JPEG screenshots", async () => {
    const input = await readFeedbackForm(form({ kind: "broke", body: "  Home didn’t update \r\n after a payment  ", shots: [jpeg(), jpeg()] }));
    expect(input).toEqual({ kind: "broke", body: "Home didn’t update \n after a payment", screenshots: [jpeg(), jpeg()] });
  });

  it("drops a choice it doesn't know rather than turning the feedback away", async () => {
    expect(await readFeedbackForm(form({ kind: "rant", body: "Hi" }))).toMatchObject({ kind: null });
    expect(await readFeedbackForm(form({ body: "Hi" }))).toMatchObject({ kind: null, screenshots: [] });
  });

  it("asks for words, a shorter message, fewer or readable screenshots", async () => {
    expect(await readFeedbackForm(form({ body: "   " }))).toEqual({ error: FEEDBACK_EMPTY });
    expect(await readFeedbackForm(form({}))).toEqual({ error: FEEDBACK_EMPTY });
    expect(await readFeedbackForm(form({ body: "x".repeat(4001) }))).toEqual({ error: FEEDBACK_TOO_LONG });
    expect(await readFeedbackForm(form({ body: "Hi", shots: [jpeg(), jpeg(), jpeg(), jpeg()] }))).toEqual({ error: FEEDBACK_TOO_MANY });
    expect(await readFeedbackForm(form({ body: "Hi", shots: [png()] }))).toEqual({ error: FEEDBACK_BAD_IMAGE });
    expect(await readFeedbackForm(form({ body: "Hi", shots: [jpeg(MAX_SCREENSHOT_BYTES + 1)] }))).toEqual({ error: FEEDBACK_BAD_IMAGE });
    const text = new FormData(); text.set("body", "Hi"); text.append("screenshot", "not a file");
    expect(await readFeedbackForm(text)).toEqual({ error: FEEDBACK_BAD_IMAGE });
  });

  it("recognises JPEGs by their first bytes", () => {
    expect(isJpeg(jpeg())).toBe(true);
    expect(isJpeg(png())).toBe(false);
    expect(isJpeg(new Uint8Array([0xff, 0xd8]))).toBe(false);
  });
});

describe("sending feedback", () => {
  const deps = (change: Partial<FeedbackDeps> = {}): FeedbackDeps => ({
    newId: () => "fb-1",
    upload: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    save: vi.fn(async () => undefined),
    ...change,
  });

  it("files screenshots under the owner and the feedback, then saves the row", async () => {
    const d = deps();
    await expect(sendFeedback(OWNER, { kind: "idea", body: "Dark mode chart", screenshots: [jpeg(), jpeg()] }, "x".repeat(400), d)).resolves.toEqual({ id: "fb-1" });
    expect(d.upload).toHaveBeenNthCalledWith(1, `${OWNER}/fb-1/1.jpg`, jpeg());
    expect(d.upload).toHaveBeenNthCalledWith(2, `${OWNER}/fb-1/2.jpg`, jpeg());
    expect(d.save).toHaveBeenCalledWith({ id: "fb-1", ownerId: OWNER, kind: "idea", body: "Dark mode chart", screenshots: [`${OWNER}/fb-1/1.jpg`, `${OWNER}/fb-1/2.jpg`], userAgent: "x".repeat(300) });
  });

  it("removes stored screenshots when the row can't be saved", async () => {
    const d = deps({ save: vi.fn(async () => { throw new Error("db down"); }) });
    await expect(sendFeedback(OWNER, { kind: null, body: "Hi", screenshots: [jpeg()] }, null, d)).rejects.toThrow("db down");
    expect(d.remove).toHaveBeenCalledWith([`${OWNER}/fb-1/1.jpg`]);
  });

  it("removes the ones already stored when a later upload fails", async () => {
    let calls = 0;
    const d = deps({ upload: vi.fn(async () => { if (++calls === 2) throw new Error("storage down"); }) });
    await expect(sendFeedback(OWNER, { kind: null, body: "Hi", screenshots: [jpeg(), jpeg()] }, null, d)).rejects.toThrow("storage down");
    expect(d.remove).toHaveBeenCalledWith([`${OWNER}/fb-1/1.jpg`]);
    expect(d.save).not.toHaveBeenCalled();
  });
});

describe("POST /api/feedback", () => {
  it("saves the signed-in person's feedback with private screenshots", async () => {
    const response = await POST(post(form({ kind: "confusing", body: "Where do budgets reset?", shots: [jpeg()] })));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.allow).toHaveBeenCalledWith(`feedback:${OWNER}`, expect.any(Number));
    expect(mocks.from).toHaveBeenCalledWith("feedback");
    expect(mocks.upload).toHaveBeenCalledWith(`${OWNER}/${body.id}/1.jpg`, jpeg(), { contentType: "image/jpeg", upsert: false });
    expect(mocks.query).toHaveBeenCalledWith(DB, INSERT_FEEDBACK, [body.id, OWNER, "confusing", "Where do budgets reset?", [`${OWNER}/${body.id}/1.jpg`], "Mozilla/5.0 (iPhone) Safari"]);
  });

  it("doesn't need storage keys for feedback without screenshots", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const response = await POST(post(form({ body: "Love it" })));
    expect(response.status).toBe(200);
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.query).toHaveBeenCalledOnce();
  });

  it("only takes feedback from the signed-in person, from the app's own pages", async () => {
    mocks.requireOwner.mockResolvedValue(Response.json({ ok: false, text: "Sign in first." }, { status: 401 }));
    expect((await POST(post(form({ body: "Hi" })))).status).toBe(401);
    expect((await POST(post(form({ body: "Hi" }), { origin: "https://elsewhere.example" }))).status).toBe(403);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("explains what to fix without storing anything", async () => {
    const response = await POST(post(form({ body: " " })));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, text: FEEDBACK_EMPTY });
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("slows down someone sending a lot", async () => {
    mocks.allow.mockResolvedValue(false);
    const response = await POST(post(form({ body: "Hi" })));
    expect(response.status).toBe(429);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("turns away a request too big to be three screenshots", async () => {
    const response = await POST(post(form({ body: "Hi" }), { "content-length": "9000000" }));
    expect(response.status).toBe(413);
    expect(mocks.allow).not.toHaveBeenCalled();
  });

  it("asks to try again when saving fails, cleans up, and leaks nothing", async () => {
    mocks.query.mockRejectedValue(new Error("connection refused at db.internal"));
    const response = await POST(post(form({ body: "Hi", shots: [jpeg()] })));
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toEqual({ ok: false, text: "That didn’t go through. Try again." });
    expect(mocks.remove).toHaveBeenCalledOnce();
  });

  it("passes the row's values in the insert's order", () => {
    expect(feedbackParams({ id: "a", ownerId: OWNER, kind: null, body: "b", screenshots: [], userAgent: null })).toEqual(["a", OWNER, null, "b", [], null]);
  });
});

describe("emailing feedback to the team", () => {
  const feedback = (change: Partial<FeedbackEmail> = {}): FeedbackEmail => ({
    id: "fb-1", kind: "broke", body: "Home <b>didn’t</b> update\nafter my lunch & coffee", name: "Ama", email: "ama@example.com",
    ownerId: OWNER, userAgent: "Mozilla/5.0 (iPhone)", sentAt: new Date("2026-12-02T08:48:38Z"), screenshots: [jpeg(), jpeg(8)], ...change,
  });

  it("reads one or more addresses and ignores anything that isn't one", () => {
    expect(readFeedbackRecipients(" Pyro@Example.com , hans@example.com,nope, ")).toEqual(["pyro@example.com", "hans@example.com"]);
    expect(readFeedbackRecipients("")).toEqual([]);
    expect(readFeedbackRecipients(undefined)).toEqual([]);
  });

  it("puts what it's about and the start of the message in the subject", async () => {
    expect((await buildFeedbackEmail(feedback())).subject).toBe("Something broke: Home <b>didn’t</b> update after my lunch & coffee");
    expect((await buildFeedbackEmail(feedback({ kind: null, body: "x".repeat(100) }))).subject).toBe(`Feedback: ${"x".repeat(59)}…`);
  });

  it("says who sent it and from what, attaches the screenshots, and escapes their words", async () => {
    const message = await buildFeedbackEmail(feedback());
    expect(message.text).toContain("Something broke from Ama");
    expect(message.text).toContain("From: Ama (ama@example.com)");
    expect(message.text).toContain("Sent: 2026-12-02 08:48 UTC");
    expect(message.text).toContain("Device: Mozilla/5.0 (iPhone)");
    expect(message.text).toContain("2 screenshots attached");
    expect(message.html).toContain("Home &lt;b&gt;didn’t&lt;/b&gt; update");
    expect(message.html).toContain("Something broke");
    expect(message.html).toContain("From Ama");
    expect(message.html).toContain("mailto:ama@example.com");
    expect(message.html).not.toContain("<b>didn");
    expect(message.attachments).toEqual([
      { filename: "screenshot-1.jpg", content: Buffer.from(jpeg()).toString("base64") },
      { filename: "screenshot-2.jpg", content: Buffer.from(jpeg(8)).toString("base64") },
    ]);
    const anonymous = await buildFeedbackEmail(feedback({ name: " ", email: null, screenshots: [] }));
    expect(anonymous.text).toContain("Something broke from Someone");
    expect(anonymous.html).not.toContain("mailto:");
  });

  it("sends through Resend, with replies going to the person", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "email-1" }), { status: 200 }));
    await expect(emailFeedback({ apiKey: "re_test", from: "Alfred <alfred@example.com>" }, ["pyro@example.com"], feedback(), fetchMock as unknown as typeof fetch)).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    const sent = JSON.parse(String(init.body));
    expect(sent).toMatchObject({ from: "Alfred <alfred@example.com>", to: ["pyro@example.com"], reply_to: "ama@example.com" });
    expect(sent.attachments).toHaveLength(2);
  });

  it("emails after answering, only when an address is set", async () => {
    await POST(post(form({ body: "Hi" })));
    expect(mocks.after).not.toHaveBeenCalled();

    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("RESEND_FROM_EMAIL", "alfred@example.com");
    vi.stubEnv("FEEDBACK_EMAIL_TO", "pyro@example.com");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const response = await POST(post(form({ kind: "idea", body: "A weekly summary", shots: [jpeg()] })));
      expect(response.status).toBe(200);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mocks.after).toHaveBeenCalledOnce();
      await (mocks.after.mock.calls[0][0] as () => Promise<void>)();
      const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
      expect(sent.to).toEqual(["pyro@example.com"]);
      expect(sent.subject).toBe("An idea: A weekly summary");
      expect(sent.reply_to).toBe("ama@example.com");
      expect(sent.attachments).toEqual([{ filename: "screenshot-1.jpg", content: Buffer.from(jpeg()).toString("base64") }]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the feedback when the email can't be sent", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("RESEND_FROM_EMAIL", "alfred@example.com");
    vi.stubEnv("FEEDBACK_EMAIL_TO", "pyro@example.com");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    try {
      const response = await POST(post(form({ body: "Hi" })));
      expect(await response.json()).toMatchObject({ ok: true });
      await expect((mocks.after.mock.calls[0][0] as () => Promise<void>)()).resolves.toBeUndefined();
      expect(mocks.query).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("sends no email when saving fails", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("RESEND_FROM_EMAIL", "alfred@example.com");
    vi.stubEnv("FEEDBACK_EMAIL_TO", "pyro@example.com");
    mocks.query.mockRejectedValue(new Error("db down"));
    expect((await POST(post(form({ body: "Hi" })))).status).toBe(500);
    expect(mocks.after).not.toHaveBeenCalled();
  });
});

describe("the Help and feedback screen", () => {
  const account = { preferredName: "Ama", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise", financialGoals: "", telegramUserId: "", telegramLocked: false, morningEnabled: true, commuteEnabled: true, eveningEnabled: true, morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00" } as unknown as AccountSettings;

  it("opens from a row under Your data", () => {
    const html = renderToStaticMarkup(createElement(SettingsScreen, { initial: account, email: "ama@example.com", hasPassword: true, strength: "gentle", home: "chat" }));
    const data = html.slice(html.indexOf('aria-label="Your data"'));
    expect(data.indexOf("Help and feedback")).toBeGreaterThan(data.indexOf("Download my data"));
    expect(data.indexOf("Help and feedback")).toBeLessThan(data.indexOf("Log out"));
  });

  it("shows the three choices, the text box, Add and a Send that waits for words", () => {
    const html = renderToStaticMarkup(createElement(FeedbackPage, { onBack: () => undefined }));
    for (const text of ["Help and feedback", "What’s it about", "Something broke", "Confusing", "An idea", "What happened", "Tell us what you saw", "Screenshots", "Add", "Cancel"]) expect(html).toContain(text);
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('aria-checked="false"');
    expect(html).toMatch(/<button type="button" class="btn" disabled=""[^>]*>(?:<span[^>]*>)+Send<\/span>/);
    expect(html).toContain('accept="image/*"');
  });
});

// Optional local SQL engine. No application configuration or live database is loaded.
const modulePath = process.env.ALFRED_PGLITE_MODULE ?? resolve("node_modules/@electric-sql/pglite/dist/index.js");
interface Database { exec(sql: string): Promise<unknown>; query<T = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> }

describe.skipIf(!existsSync(modulePath))("feedback table on an ephemeral PostgreSQL", () => {
  let db: Database;
  beforeAll(async () => {
    const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(modulePath).href) as { PGlite: new () => Database };
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
      create table public.profiles(id uuid primary key);
      create schema storage;
      create table storage.buckets(id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);`);
    const migration = readFileSync(resolve("supabase/migrations/20261202130000_feedback.sql"), "utf8");
    await db.exec(migration);
    await db.exec(migration); // Safe to run twice.
    await db.query("insert into public.profiles(id) values($1),($2)", [OWNER, OTHER]);
  }, 30_000);
  afterAll(async () => { await db?.close(); });

  const row = (id: string, owner: string, body = "Home didn’t update") =>
    feedbackParams({ id, ownerId: owner, kind: "broke", body, screenshots: [`${owner}/${id}/1.jpg`], userAgent: "Safari" });

  it("stores feedback with its screenshots' paths", async () => {
    await db.query(INSERT_FEEDBACK, row("00000000-0000-4000-8000-0000000000a1", OWNER));
    const { rows } = await db.query<{ kind: string; screenshots: string[] }>("select kind, screenshots from public.feedback");
    expect(rows).toEqual([{ kind: "broke", screenshots: [`${OWNER}/00000000-0000-4000-8000-0000000000a1/1.jpg`] }]);
  });

  it("refuses empty text, unknown choices and a fourth screenshot", async () => {
    await expect(db.query(INSERT_FEEDBACK, row("00000000-0000-4000-8000-0000000000a2", OWNER, "  "))).rejects.toThrow();
    await expect(db.query(INSERT_FEEDBACK, ["00000000-0000-4000-8000-0000000000a3", OWNER, "rant", "Hi", [], null])).rejects.toThrow();
    await expect(db.query(INSERT_FEEDBACK, ["00000000-0000-4000-8000-0000000000a4", OWNER, null, "Hi", ["a", "b", "c", "d"], null])).rejects.toThrow();
  });

  it("lets a signed-in person read only their own, and write none", async () => {
    await db.query(INSERT_FEEDBACK, row("00000000-0000-4000-8000-0000000000b1", OTHER));
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [OWNER]);
    await db.exec("set role authenticated");
    const { rows } = await db.query<{ owner_id: string }>("select owner_id from public.feedback");
    expect(rows.map((item) => item.owner_id)).toEqual([OWNER]);
    await expect(db.query(INSERT_FEEDBACK, row("00000000-0000-4000-8000-0000000000b2", OWNER))).rejects.toThrow();
    await db.exec("reset role");
    await db.exec("set role anon");
    await expect(db.query("select * from public.feedback")).rejects.toThrow();
    await db.exec("reset role");
  });

  it("keeps the screenshot bucket private and JPEG-only", async () => {
    const { rows } = await db.query("select public, file_size_limit::int as size, allowed_mime_types from storage.buckets where id = 'feedback'");
    expect(rows).toEqual([{ public: false, size: MAX_SCREENSHOT_BYTES, allowed_mime_types: ["image/jpeg"] }]);
  });

  it("goes when the account goes", async () => {
    await db.query("delete from public.profiles where id = $1", [OTHER]);
    expect((await db.query("select count(*)::int as n from public.feedback where owner_id = $1", [OTHER])).rows[0]).toEqual({ n: 0 });
  });
});
