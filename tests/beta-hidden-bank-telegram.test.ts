import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { welcomeFor } from "@/lib/conversation/welcome";
import type { UserProfile } from "@/lib/config";

vi.mock("next/navigation", async (original) => ({ ...await original<typeof import("next/navigation")>(), useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const profile: UserProfile = {
  profileId: "synthetic-profile",
  telegramUserId: 1,
  spreadsheetId: "synthetic-sheet",
  currency: "USD",
  timezone: "UTC",
  preferredName: "Sam",
  communicationPreference: "concise",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("bank texts and Telegram stay hidden for the beta", () => {
  it("doesn't point a new person to bank messages in Settings", async () => {
    vi.stubEnv("NEXT_PUBLIC_ALFRED_BANK", "");
    const welcome = await welcomeFor(profile, null);
    expect(welcome).toContain("Spent $12 on lunch");
    expect(welcome).not.toMatch(/bank/i);
  });

  it("points to bank messages again once they're turned on", async () => {
    vi.stubEnv("NEXT_PUBLIC_ALFRED_BANK", "on");
    expect(await welcomeFor(profile, null)).toContain("Settings → Bank messages");
  });

  it("has no Telegram in Settings at all", () => {
    expect(existsSync("app/settings/telegram/page.tsx")).toBe(false);
    expect(existsSync("lib/web/telegram-flag.ts")).toBe(false);
    for (const file of ["app/settings/settings-screen.tsx", "app/settings/page.tsx"]) {
      expect(readFileSync(file, "utf8")).not.toMatch(/telegram/i);
    }
  });
});
