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

  it("returns the app's 404 for /settings/telegram", async () => {
    vi.stubEnv("NEXT_PUBLIC_ALFRED_TELEGRAM", "");
    const { default: TelegramSettingsPage } = await import("@/app/settings/telegram/page");
    try { TelegramSettingsPage(); throw new Error("expected a 404"); }
    catch (error) { expect((error as { digest?: string }).digest).toMatch(/^NEXT_HTTP_ERROR_FALLBACK;404/); }
  });

  it("opens /settings/telegram when Telegram is on", async () => {
    vi.stubEnv("NEXT_PUBLIC_ALFRED_TELEGRAM", "on");
    const { default: TelegramSettingsPage } = await import("@/app/settings/telegram/page");
    expect(() => TelegramSettingsPage()).not.toThrow();
  });
});
