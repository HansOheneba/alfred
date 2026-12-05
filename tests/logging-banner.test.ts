import { readFile, readdir } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { SupabaseSettings } from "@/lib/config";

const mocks = vi.hoisted(() => ({ query: vi.fn(), requireOwner: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));
vi.mock("@/lib/web/api", () => ({ requireOwner: mocks.requireOwner }));
vi.mock("@/lib/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { DELETE as notNow } from "@/app/api/bank/automation/banner/route";
import { HomeScreen } from "@/app/dashboard/home";
import { dismissLoggingBanner, LOGGING_SETUP_FROM_HOME } from "@/app/dashboard/logging-banner";
import { homeLoggingBanner, showsLoggingBanner } from "@/lib/bank/automated-logging-store";
import { newIngestToken } from "@/lib/bank/store";

// Synthetic configuration and rows; every database call goes to an in-memory PostgreSQL.
const settings = {} as SupabaseSettings;
const OWNER = "00000000-0000-4000-8000-0000000000b1";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

describe("the automated logging banner on Home", () => {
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
    mocks.query.mockReset();
    mocks.query.mockImplementation(async (_configuration, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows);
    mocks.requireOwner.mockResolvedValue({ profile: { profileId: OWNER }, settings: { supabase: settings } });
  });
  afterAll(async () => { vi.unstubAllEnvs(); await db?.close(); });

  const tapNotNow = () => notNow(new Request("https://alfred.test/api/bank/automation/banner", { method: "DELETE", headers: { origin: "https://alfred.test", host: "alfred.test" } }));

  it("shows on an iPhone that gets balance texts and hasn't linked the shortcut, even with a key not used yet", async () => {
    expect(await homeLoggingBanner(settings, OWNER, IPHONE)).toBe(true);
    await db.query("insert into public.ingest_tokens (owner_id, token_hash) values ($1::uuid, $2)", [OWNER, newIngestToken().hash]);
    expect(await homeLoggingBanner(settings, OWNER, IPHONE)).toBe(true);
  });

  it("is hidden for good after Not now, on this account", async () => {
    const response = await tapNotNow();
    expect(response.status).toBe(200);
    expect(await showsLoggingBanner(settings, OWNER)).toBe(false);
    expect((await tapNotNow()).status).toBe(200);
    expect(await homeLoggingBanner(settings, OWNER, IPHONE)).toBe(false);
  });

  it("is hidden once the shortcut is linked", async () => {
    await db.query("insert into public.ingest_tokens (owner_id, token_hash, last_used_at) values ($1::uuid, $2, now())", [OWNER, newIngestToken().hash]);
    expect(await homeLoggingBanner(settings, OWNER, IPHONE)).toBe(false);
  });

  it("is never shown off an iPhone, or with balance texts off, and doesn't ask the database", async () => {
    for (const userAgent of [ANDROID, MAC, null]) expect(await homeLoggingBanner(settings, OWNER, userAgent)).toBe(false);
    vi.stubEnv("ALFRED_BANK_TEXTS", "off");
    expect(await homeLoggingBanner(settings, OWNER, IPHONE)).toBe(false);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("shows none when the check fails, so Home still opens", async () => {
    mocks.query.mockRejectedValueOnce(new Error("database down"));
    expect(await homeLoggingBanner(settings, OWNER, IPHONE)).toBe(false);
  });

  it("refuses Not now from another site", async () => {
    const response = await notNow(new Request("https://alfred.test/api/bank/automation/banner", { method: "DELETE", headers: { origin: "https://evil.test", host: "alfred.test" } }));
    expect(response.status).toBe(403);
    expect(await showsLoggingBanner(settings, OWNER)).toBe(true);
  });
});

describe("the banner itself", () => {
  const home = (loggingBanner: boolean) => renderToStaticMarkup(createElement(HomeScreen, {
    name: "Ama", currency: "GHS", today: "2026-11-29", monthly: [{ month: "2026-11", income: 0, spent: 0 }], monthCategories: {}, budgets: [], recent: [], hasPayments: false, loggingBanner,
  }));

  it("sits right under Left this month with its title, Set it up to Step 1, Not now and Alfred", () => {
    const html = home(true);
    const banner = html.match(/<section class="logging-banner".*?<\/section>/)?.[0] ?? "";
    expect(banner).toContain(">Log your payments automatically</h2>");
    expect(banner).toContain(`<a class="go" href="${LOGGING_SETUP_FROM_HOME.replace("&", "&amp;")}">Set it up</a>`);
    expect(banner).toContain('<button type="button">Not now</button>');
    expect(banner).toContain('src="/alfred.png"');
    expect(LOGGING_SETUP_FROM_HOME).toBe("/onboarding/texts?start=add");
    expect(html.indexOf("Left this month")).toBeLessThan(html.indexOf("logging-banner"));
    expect(html.slice(html.indexOf("Left this month"), html.indexOf("logging-banner"))).toMatch(/<\/section><section class="$/);
  });

  it("isn't there unless Home is told to show it", () => {
    expect(home(false)).not.toContain("logging-banner");
  });

  it("Not now saves the answer with DELETE /api/bank/automation/banner, and a failed save is only false", async () => {
    const request = vi.fn(async () => Response.json({ ok: true }));
    expect(await dismissLoggingBanner(request as unknown as typeof fetch)).toBe(true);
    expect(request).toHaveBeenCalledWith("/api/bank/automation/banner", { method: "DELETE" });
    expect(await dismissLoggingBanner((async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBe(false);
  });
});
