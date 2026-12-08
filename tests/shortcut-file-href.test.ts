import { describe, expect, it } from "vitest";

import { shortcutFileHref, SHORTCUT_FILE } from "@/lib/onboarding/balance-texts";

const ORIGIN = "https://alfred.example";
const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
const CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1";
const FIREFOX = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/146.0 Mobile/15E148 Safari/605.1.15";
const HOME_SCREEN = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

describe("Add the shortcut on an iPhone", () => {
  it("opens the file this build serves straight from Safari", () => {
    expect(shortcutFileHref(ORIGIN, { userAgent: SAFARI })).toBe(SHORTCUT_FILE);
  });

  it("from Alfred on the Home Screen, opens the Add the shortcut page in Safari, so Alfred stays on screen", () => {
    expect(shortcutFileHref(ORIGIN, { userAgent: HOME_SCREEN, standalone: true })).toBe("x-safari-https://alfred.example/add-shortcut");
  });

  it("opens the same file in Safari from Chrome and other browsers, which only save it to Files", () => {
    for (const userAgent of [CHROME, FIREFOX]) {
      expect(shortcutFileHref(ORIGIN, { userAgent })).toBe(`x-safari-https://alfred.example${SHORTCUT_FILE}`);
    }
  });
});

describe("the Add the shortcut page Safari opens", () => {
  it("shows the shortcut and one button that opens the file, with no sign-in", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: AddShortcutPage } = await import("@/app/add-shortcut/page");
    const markup = renderToStaticMarkup(createElement(AddShortcutPage));
    expect(markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).toBe("Add Send to Alfred Send to Alfred Add the shortcut");
    expect([...markup.matchAll(/<a [^>]*href="([^"]+)"/g)].map((match) => match[1])).toEqual([SHORTCUT_FILE]);
  });
});
