import { describe, expect, it } from "vitest";

import { shortcutFileHref, SHORTCUT_FILE } from "@/lib/onboarding/balance-texts";

const ORIGIN = "https://alfred.example";
const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
const CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1";
const FIREFOX = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/146.0 Mobile/15E148 Safari/605.1.15";
const HOME_SCREEN = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

describe("Add the shortcut on an iPhone", () => {
  it("opens the file straight from Safari and from Alfred on the home screen", () => {
    expect(shortcutFileHref(ORIGIN, { userAgent: SAFARI })).toBe(SHORTCUT_FILE);
    expect(shortcutFileHref(ORIGIN, { userAgent: HOME_SCREEN, standalone: true })).toBe(SHORTCUT_FILE);
  });

  it("opens the same file in Safari from Chrome and other browsers, which only save it to Files", () => {
    for (const userAgent of [CHROME, FIREFOX]) {
      expect(shortcutFileHref(ORIGIN, { userAgent })).toBe(`x-safari-https://alfred.example${SHORTCUT_FILE}`);
    }
  });
});

describe("the iCloud link for Add the shortcut", () => {
  it("is the staging shortcut on staging and nothing elsewhere, so other hosts get the file", async () => {
    const { shortcutIcloudUrl } = await import("@/lib/onboarding/balance-texts");
    expect(shortcutIcloudUrl("alfred-staging.designtechie.com")).toBe("https://www.icloud.com/shortcuts/03fe865e6c2549f8a261f4cef8d2f085");
    expect(shortcutIcloudUrl("app.alfred-staging.designtechie.com")).toBe("https://www.icloud.com/shortcuts/03fe865e6c2549f8a261f4cef8d2f085");
    expect(shortcutIcloudUrl("alfred.designtechie.com")).toBeNull();
    expect(shortcutIcloudUrl("app.alfred.designtechie.com")).toBeNull();
    expect(shortcutIcloudUrl("localhost:3000")).toBeNull();
  });
});
