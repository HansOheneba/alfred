import { afterEach, describe, expect, it, vi } from "vitest";

import { ALFRED_STAGING_PROJECT_REF, ALFRED_SUPABASE_HOST, ALFRED_SUPABASE_PROJECT_REF } from "@/lib/config";
import { getDatabaseSettings } from "@/lib/env";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

function useDatabase(url: string) {
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("SUPABASE_DB_PASSWORD", "synthetic-only");
}

describe("which database Alfred may use", () => {
  it("uses the live database", () => {
    useDatabase(`https://${ALFRED_SUPABASE_PROJECT_REF}.supabase.co`);
    expect(getDatabaseSettings()).toMatchObject({ projectRef: ALFRED_SUPABASE_PROJECT_REF, user: `postgres.${ALFRED_SUPABASE_PROJECT_REF}`, host: ALFRED_SUPABASE_HOST });
  });

  it("uses the staging database", () => {
    useDatabase(`https://${ALFRED_STAGING_PROJECT_REF}.supabase.co`);
    expect(getDatabaseSettings()).toMatchObject({ projectRef: ALFRED_STAGING_PROJECT_REF, user: `postgres.${ALFRED_STAGING_PROJECT_REF}`, host: ALFRED_SUPABASE_HOST });
  });

  it("refuses any other database", () => {
    useDatabase("https://someoneelse0000000000.supabase.co");
    expect(() => getDatabaseSettings()).toThrow("SUPABASE_URL is not the Alfred project.");
    useDatabase(`http://${ALFRED_STAGING_PROJECT_REF}.supabase.co`);
    expect(() => getDatabaseSettings()).toThrow("SUPABASE_URL is not the Alfred project.");
  });
});

describe("Alfred's addresses", () => {
  it("are the live ones unless told otherwise", async () => {
    vi.stubEnv("NEXT_PUBLIC_ALFRED_APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_ALFRED_SITE_URL", "");
    const config = await import("@/lib/config");
    expect(config.APP_URL).toBe("https://app.alfred.designtechie.com");
    expect(config.SITE_URL).toBe("https://alfred.designtechie.com");
  });

  it("follow staging's addresses, and keep its sign-in apart from the live one", async () => {
    vi.stubEnv("NEXT_PUBLIC_ALFRED_APP_URL", "https://app.alfred-staging.designtechie.com");
    vi.stubEnv("NEXT_PUBLIC_ALFRED_SITE_URL", "https://alfred-staging.designtechie.com");
    const { authCookieDomain, SHARED_COOKIE_DOMAIN } = await import("@/lib/web/cookie-domain");
    expect(SHARED_COOKIE_DOMAIN).toBe(".alfred-staging.designtechie.com");
    expect(authCookieDomain("app.alfred-staging.designtechie.com")).toBe(".alfred-staging.designtechie.com");
    expect(authCookieDomain("app.alfred.designtechie.com")).toBeUndefined();
  });

  it("ignore an address that isn't a plain https one", async () => {
    vi.stubEnv("NEXT_PUBLIC_ALFRED_APP_URL", "http://evil.example.com");
    vi.stubEnv("NEXT_PUBLIC_ALFRED_SITE_URL", "https://alfred-staging.designtechie.com/path");
    const config = await import("@/lib/config");
    expect(config.APP_URL).toBe("https://app.alfred.designtechie.com");
    expect(config.SITE_URL).toBe("https://alfred.designtechie.com");
  });
});
