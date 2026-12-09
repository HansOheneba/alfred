import { readFile, readdir } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { SupabaseSettings } from "@/lib/config";

const mocks = vi.hoisted(() => ({ query: vi.fn(), requireOwner: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/web/api", () => ({ requireOwner: mocks.requireOwner, fail: (text: string, status: number) => Response.json({ ok: false, text }, { status }) }));
vi.mock("@/lib/env", () => ({ getDatabaseSettings: () => settings }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/lib/security/db-rate-limit", () => ({ DbRateLimiter: class { async allow() { return true; } } }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/app/settings/actions", () => ({ setHomeScreen: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: vi.fn() }));
vi.mock("@/app/components/app-shell", () => ({ useAppearanceChoice: () => ["system", vi.fn()] }));
vi.mock("@/app/settings/device-notifications", () => ({ useDeviceNotifications: () => ({ on: false, checked: false, busy: true, error: "", toggle: vi.fn() }) }));

import { POST as unlink } from "@/app/api/bank/automation/unlink/route";
import { DELETE as turnOff } from "@/app/api/bank/token/route";
import { POST as ingest } from "@/app/api/ingest/sms/route";
import { SettingsScreen } from "@/app/settings/settings-screen";
import type { AccountSettings } from "@/lib/accounts/settings-store";
import { lastTextLabel, type AutomatedLogging } from "@/lib/bank/automated-logging";
import { loadAutomatedLogging } from "@/lib/bank/automated-logging-store";
import { newIngestToken } from "@/lib/bank/store";

// Synthetic configuration and rows; every database call goes to an in-memory PostgreSQL.
const settings = {} as SupabaseSettings;
const OWNER = "00000000-0000-4000-8000-0000000000a1";

describe("Automated logging status, unlink and turn off on an ephemeral PostgreSQL", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    }
  }, 60_000);
  beforeEach(async () => {
    vi.stubEnv("ALFRED_BANK_TEXTS", "on");
    await db.exec("truncate auth.users cascade");
    await db.query("insert into auth.users(id) values($1::uuid)", [OWNER]);
    mocks.query.mockImplementation(async (_configuration, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
    mocks.requireOwner.mockResolvedValue({ profile: { profileId: OWNER }, settings: { supabase: settings } });
  });
  afterAll(async () => { vi.unstubAllEnvs(); await db?.close(); });

  /** Alfred's "set it up again" cards in Chat, oldest first. */
  const setupOffers = async () => (await db.query<{ body: string }>("select body from public.messages where owner_id = $1::uuid and meta->'setupGuide'->>'step' = 'offer' order by created_at", [OWNER])).rows.map((row) => row.body);
  const setUp = async () => {
    const { token, hash } = newIngestToken();
    await db.query("insert into public.ingest_tokens (owner_id, token_hash) values ($1::uuid, $2)", [OWNER, hash]);
    return token;
  };
  // "Link to my account": the shortcut's first call with the key.
  const link = (token: string) => ingest(new Request("https://alfred.test/api/ingest/sms", { method: "POST", headers: { authorization: `Bearer ${token}`, "x-alfred-link": "1" }, body: "" }));
  const shortcutText = (createdAt: string, channel = "shortcut") => db.query(
    `insert into public.bank_messages (owner_id, source, channel, text_hash, direction, kind, amount, occurred_at, status, raw, created_at)
     values ($1::uuid, 'momo', $2, $3, 'out', 'payment', 5, $4::timestamptz, 'recorded', 'Fictional payment text', $4::timestamptz)`,
    [OWNER, channel, `hash-${createdAt}-${channel}`, createdAt],
  );

  it("is not set up with no key, not linked with an unused key, and on once the shortcut has used it", async () => {
    expect(await loadAutomatedLogging(settings, OWNER)).toEqual({ status: "not_set_up" });
    const token = await setUp();
    expect(await loadAutomatedLogging(settings, OWNER)).toEqual({ status: "not_linked", lastText: null });
    expect((await link(token)).status).toBe(200);
    expect(await loadAutomatedLogging(settings, OWNER)).toEqual({ status: "on", lastText: null });
  });

  it("gives the time of the latest text that came through the shortcut", async () => {
    await link(await setUp());
    await shortcutText("2026-12-01T08:14:00Z");
    await shortcutText("2026-12-04T10:56:00Z");
    await shortcutText("2026-12-04T11:30:00Z", "screenshot");
    expect(await loadAutomatedLogging(settings, OWNER)).toEqual({ status: "on", lastText: "2026-12-04T10:56:00.000Z" });
  });

  it("says the automation sends no text until a real text comes through, and counts a text that wasn't a payment", async () => {
    const token = await setUp();
    await link(token);
    const send = (body: string) => ingest(new Request("https://alfred.test/api/ingest/sms", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "text/plain" }, body }));
    expect((await send("")).status).toBe(400);
    expect(await loadAutomatedLogging(settings, OWNER)).toMatchObject({ status: "on", lastText: null, problem: "no_text" });
    // after() is mocked away, so the route's bookkeeping is done here as the route does it.
    await db.query("update public.ingest_tokens set last_text_at = now() + interval '1 second', last_text_kept = false where owner_id = $1::uuid", [OWNER]);
    const logging = await loadAutomatedLogging(settings, OWNER);
    expect(logging).toMatchObject({ status: "on" });
    expect(logging).not.toHaveProperty("problem");
    expect(logging.status !== "not_set_up" && logging.lastText).toBeTruthy();
  });

  it("Unlink stops the old key working and leaves the setup Not linked", async () => {
    const token = await setUp();
    await link(token);
    await shortcutText("2026-12-04T10:56:00Z");
    const response = await unlink();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, logging: { status: "not_linked", lastText: "2026-12-04T10:56:00.000Z" } });
    const refused = await link(token);
    expect(refused.status).toBe(401);
    expect(await loadAutomatedLogging(settings, OWNER)).toEqual({ status: "not_linked", lastText: "2026-12-04T10:56:00.000Z" });
    expect(await setupOffers()).toEqual(["Automated logging is unlinked. I can set it up again with you right here whenever you like."]);
  });

  it("Unlink with nothing set up changes nothing", async () => {
    expect((await unlink()).status).toBe(404);
    expect(await loadAutomatedLogging(settings, OWNER)).toEqual({ status: "not_set_up" });
    expect(await setupOffers()).toEqual([]);
  });

  it("Turn off removes the setup and the key with it", async () => {
    const token = await setUp();
    await link(token);
    expect((await turnOff()).status).toBe(200);
    expect(await loadAutomatedLogging(settings, OWNER)).toEqual({ status: "not_set_up" });
    expect((await link(token)).status).toBe(401);
    expect(await setupOffers()).toEqual(["Automated logging is off. I can set it up again with you right here whenever you like."]);
  });

  it("only the signed-in owner can unlink", async () => {
    mocks.requireOwner.mockResolvedValue(Response.json({ ok: false, text: "Sign in first." }, { status: 401 }));
    const token = await setUp();
    await link(token);
    expect((await unlink()).status).toBe(401);
    expect(await loadAutomatedLogging(settings, OWNER)).toEqual({ status: "on", lastText: null });
  });
});

describe("Last text", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  it("reads as the day and a 24-hour time in the person's time zone", () => {
    expect(lastTextLabel("2026-12-04T10:56:00Z", now, "Africa/Accra")).toBe("Today, 10:56");
    expect(lastTextLabel("2026-12-03T21:03:00Z", now, "Africa/Accra")).toBe("Yesterday, 21:03");
    expect(lastTextLabel("2026-11-30T08:14:00Z", now, "Africa/Accra")).toBe("Monday, 08:14");
    expect(lastTextLabel("2026-11-20T08:14:00Z", now, "Africa/Accra")).toBe("20 Nov, 08:14");
    expect(lastTextLabel("2025-11-20T08:14:00Z", now, "Africa/Accra")).toBe("20 Nov 2025, 08:14");
    // 23:30 in Accra is already tomorrow in Warsaw.
    expect(lastTextLabel("2026-12-03T23:30:00Z", now, "Europe/Warsaw")).toBe("Today, 00:30");
  });
});

describe("the Automated logging screen", () => {
  const account = { preferredName: "Ama Mensah", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise", financialGoals: "",
    telegramUserId: "", telegramLocked: false, morningEnabled: true, commuteEnabled: true, eveningEnabled: true, morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00" } as AccountSettings;
  const today = new Date();
  today.setUTCHours(10, 56, 0, 0);
  const render = (logging: AutomatedLogging, start: "automated-logging" | "unlink" | "turn-off" = "automated-logging") =>
    renderToStaticMarkup(createElement(SettingsScreen, { initial: account, email: "ama@example.com", hasPassword: true, home: "chat", automatedLogging: logging, start }));
  const page = (html: string) => html.slice(html.indexOf('aria-label="Automated logging"'));
  const labels = (html: string) => [...page(html).matchAll(/class="label">([^<]+)</g)].map((match) => match[1]);

  it("On: Status On in green, the last text, This iPhone Linked, then Link again, Unlink, Set up again and Turn off", () => {
    const html = render({ status: "on", lastText: today.toISOString() });
    expect(labels(html)).toEqual(["Status", "Last text", "This iPhone", "Link again", "Unlink", "Set up again", "Turn off"]);
    expect(page(html)).toContain('class="value good">On<');
    expect(page(html)).toContain("Today, 10:56");
    expect(page(html)).toContain(">Linked<");
    expect(page(html)).toContain('href="/onboarding/texts"');
    expect(page(html)).toMatch(/class="row slim danger"[^>]*><span class="label">Unlink</);
    expect(page(html)).toMatch(/class="row slim danger"[^>]*><span class="label">Turn off</);
  });

  it("On with no text yet: Status On in green and Last text None yet", () => {
    const html = render({ status: "on", lastText: null });
    expect(labels(html)).toEqual(["Status", "Last text", "This iPhone", "Link again", "Unlink", "Set up again", "Turn off"]);
    expect(page(html)).toContain('class="value good">On<');
    expect(page(html)).toMatch(/Last text<\/span><span class="value">None yet</);
    expect(page(html)).toContain(">Linked<");
  });

  it("Not linked: no Unlink, and no Last text row when no text has come", () => {
    const html = render({ status: "not_linked", lastText: null });
    expect(labels(html)).toEqual(["Status", "This iPhone", "Link again", "Set up again", "Turn off"]);
    expect(page(html)).toContain('class="value">Not linked<');
    expect(page(html)).not.toContain("value good");
  });

  it("Not set up: only Status and Set up", () => {
    const html = render({ status: "not_set_up" });
    expect(labels(html)).toEqual(["Status", "Set up"]);
    expect(page(html)).toContain("Not set up");
    expect(page(html)).toContain('href="/onboarding/texts"');
  });

  it("the Settings row says where it stands and opens the screen instead of setup", () => {
    for (const [logging, value] of [[{ status: "on", lastText: null }, "On"], [{ status: "not_linked", lastText: null }, "Not linked"], [{ status: "not_set_up" }, "Not set up"]] as const) {
      const html = renderToStaticMarkup(createElement(SettingsScreen, { initial: account, email: "ama@example.com", hasPassword: true, home: "chat", automatedLogging: logging }));
      expect(html).toMatch(new RegExp(`<button type="button" class="row">.*?Automated logging</span><span class="value">${value}<`));
    }
  });

  it("asks before Unlink and Turn off, in the design's words", () => {
    const unlinking = render({ status: "on", lastText: null }, "unlink");
    expect(unlinking).toContain("Unlink this iPhone?");
    expect(unlinking).toContain("Payment texts from this iPhone stop coming to Alfred until you link it again.");
    expect(unlinking).toMatch(/class="btn go"[^>]*>(<span[^>]*>)*Unlink</);
    const off = render({ status: "on", lastText: null }, "turn-off");
    expect(off).toContain("Turn off automated logging?");
    expect(off).toContain("Alfred stops taking payment texts. Delete the automation in the Shortcuts app on your iPhone too.");
    expect(off).toMatch(/class="btn go"[^>]*>(<span[^>]*>)*Turn off</);
  });
});
