import { existsSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { BalanceTextsScreens } from "@/app/onboarding/balance-texts";
import { iosTooOld, shortcutsGuideFor, showsBalanceTexts, SHORTCUTS_GUIDES, themed, type GuideFit, type TextsPhase } from "@/lib/onboarding/balance-texts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

/** The one screen a person sees when the step opens on `start`. */
function screenAt(start: TextsPhase, guide: GuideFit = "ios27", Screens = BalanceTextsScreens) {
  const markup = renderToStaticMarkup(createElement(Screens, { active: true, guide, start, onDone: () => undefined }));
  const shown = markup.split("<section class=\"screen").filter((section) => / bt on"/.test(section));
  expect(shown).toHaveLength(1);
  return shown[0];
}
const text = (markup: string) => markup.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&gt;/g, ">").replace(/\u00a0/g, " ");
const buttons = (markup: string) => [...markup.matchAll(/<(?:button|a) [^>]*class="btn [^"]*"[^>]*>([^<]*)</g)].map((match) => match[1].replace(/&#x27;/g, "'"));
const title = (markup: string) => text(markup.match(/<h2>.*<\/h2>/)?.[0] ?? "");

// Safari on iOS 26 and later says iPhone OS 18_6 whatever the real version; its Version/NN is the real one.
const UA = {
  safari27: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
  safari26: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
  safari18: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  safari17: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1",
  chromeFrozen: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1",
  chrome17: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  edgeFrozen: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/143.0.3650.70 Mobile/15E148 Safari/605.1.15",
  homeScreenFrozen: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  homeScreen17: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
};

describe("which video an iPhone gets", () => {
  it("goes by Safari's own version in Safari", () => {
    expect(shortcutsGuideFor(UA.safari27)).toBe("ios27");
    for (const old of [UA.safari26, UA.safari18, UA.safari17]) expect(shortcutsGuideFor(old)).toBe("automation-tab");
  });

  it("outside Safari, trusts only an iOS number below the frozen 18_6 as old", () => {
    for (const old of [UA.chrome17, UA.homeScreen17]) expect(shortcutsGuideFor(old)).toBe("automation-tab");
    // Edge's Version/18.0 is Edge's own, not the iOS version.
    // The frozen 18_6 could be iOS 18, 26 or 27, so they pick.
    for (const frozen of [UA.chromeFrozen, UA.edgeFrozen, UA.homeScreenFrozen]) expect(shortcutsGuideFor(frozen)).toBe("unsure");
  });

  it("lets them pick when the phone can't be told", () => {
    for (const unknown of ["", null, "Mozilla/5.0 (iPhone)"]) expect(shortcutsGuideFor(unknown)).toBe("unsure");
  });

  it("asks which iOS before showing a video, with both choices", () => {
    const screen = screenAt("video", "unsure");
    expect(screen).toContain("Which iOS is your iPhone on?");
    expect(screen).toMatch(/role="radio" aria-checked="false"[^>]*>iOS 27</);
    expect(screen).toMatch(/role="radio" aria-checked="false"[^>]*>iOS 26 or earlier</);
    expect(screen).not.toContain("<video");
  });

  it("leaves out iPhones too old for the automation, and only those", () => {
    const old = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_7_10 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
    expect(iosTooOld(old)).toBe(true);
    expect(showsBalanceTexts(old, true)).toBe(false);
    for (const ua of [UA.safari17, UA.homeScreen17, UA.homeScreenFrozen, UA.safari27]) {
      expect(iosTooOld(ua)).toBe(false);
      expect(showsBalanceTexts(ua, true)).toBe(true);
    }
  });
});

const rows = (markup: string) =>
  [...markup.matchAll(/<li class="bt-row" data-state="([a-z]+)"[^>]*>.*?<b>([^<]*)<\/b>(?:<\/span><span class="bt-value">([^<]*))?/g)].map(([, state, title, value]) => `${title}: ${state}${value ? ` (${value})` : ""}`);

describe("the intro", () => {
  it("lists the four things the setup needs, then says only payment texts reach Alfred, above Set it up and Not now", () => {
    for (const guide of ["ios27", "automation-tab"] as const) {
      const screen = screenAt("intro", guide);
      expect(rows(screen)).toEqual(["Copy your key: todo", "Add the shortcut: todo", "Link to your account: todo", "Turn on the automation: todo"]);
      expect(text(screen)).toContain("Turn on the automationOnly payment texts reach Alfred.Codes, chats and everything else stay on your phone.");
      expect(buttons(screen)).toEqual(["Set it up", "Not now"]);
    }
  });
});

describe("Step 3, turn on the automation", () => {
  it("shows the text turning into a log card, the first three ticked, the automation Off, and only Show me how", () => {
    const screen = screenAt("automation");
    expect(text(screen)).toContain("Step 4 of 4");
    expect(title(screen)).toBe("Last step: turn on the automation");
    expect(screen).toContain('class="bt-sms"');
    expect(screen).toContain('class="alfred-notice"');
    expect(rows(screen)).toEqual(["Key copied: done", "Shortcut added: done", "Linked to your account: done", "Turn on the automation: now (Off)"]);
    expect(buttons(screen)).toEqual(["Show me how"]);
  });
});

describe("the video", () => {
  it("plays the video of the theme's look in a phone, muted and inline, starting from Play, with Done and Open Shortcuts", () => {
    const screen = screenAt("video");
    expect(text(screen)).toContain("Step 4 of 4");
    expect(title(screen)).toBe("Turn on the automation");
    expect(screen).not.toMatch(/bt-progress|<progress/);
    for (const theme of ["light", "dark"] as const) {
      const src = themed(SHORTCUTS_GUIDES.ios27.video!, theme);
      const poster = themed(SHORTCUTS_GUIDES.ios27.poster, theme);
      const video = screen.match(new RegExp(`<video class="bt-${theme}"[^>]*>`))?.[0] ?? "";
      expect(video).toContain(`data-file="${src}"`);
      expect(screen).toContain(`<img class="bt-${theme}" src="${poster}" alt="" aria-hidden="true"/>`);
      expect(video).toMatch(/ muted=""/);
      expect(video).toMatch(/ loop=""/);
      expect(video).toMatch(/ playsInline=""/);
      expect(video).not.toMatch(/autoplay/i);
      expect(existsSync(path.join("public", src))).toBe(true);
      expect(existsSync(path.join("public", poster))).toBe(true);
    }
    expect(screen).toMatch(/<button type="button" class="bt-play" aria-label="Play" aria-busy="false"[^>]*>/);
    expect(screen).toContain('class="bt-scrub"');
    expect(screen).toContain('<a class="btn secondary" href="shortcuts://open-shortcut?name=Send%20to%20Alfred">Open Shortcuts</a>');
    expect(buttons(screen)).toEqual(["Done", "Open Shortcuts"]);
  });

  it("gives iOS 26 and earlier their own video, from the Automation tab", () => {
    const screen = screenAt("video", "automation-tab");
    for (const theme of ["light", "dark"] as const) {
      const src = themed(SHORTCUTS_GUIDES["automation-tab"].video!, theme);
      const poster = themed(SHORTCUTS_GUIDES["automation-tab"].poster, theme);
      expect(src).toContain("/automation-tab/");
      expect(screen).toContain(`data-file="${src}"`);
      expect(screen).toContain(`<img class="bt-${theme}" src="${poster}"`);
      expect(existsSync(path.join("public", src))).toBe(true);
      expect(existsSync(path.join("public", poster))).toBe(true);
    }
  });

  it("has no step-by-step guide left", () => {
    for (const start of ["intro", "add", "link", "automation", "video", "done"] as const) {
      expect(text(screenAt(start))).not.toMatch(/step by step|I've done it|Make it automatic|Waiting/);
    }
  });
});

describe("checking a real text comes through", () => {
  it("asks for a payment, waits for its text, and lets them leave to check later", () => {
    const screen = screenAt("check");
    expect(title(screen)).toBe("Now try it with a payment");
    expect(text(screen)).toContain("Waiting for your payment text");
    expect(buttons(screen)).toEqual(["Watch the video again", "I’ll check later"]);
  });

  it("repeats under the video the three settings people miss", () => {
    const screen = text(screenAt("video"));
    for (const setting of ["Texts containing “GHS”", "Run Immediately", "Confirm Before Run", "Shortcut Input"]) expect(screen).toContain(setting);
  });
});

describe("You're all set", () => {
  it("ticks all four, says what happens now, and has only Done", () => {
    const screen = screenAt("done");
    expect(title(screen)).toBe("You’re all set");
    expect(text(screen)).toContain("Alfred will log your payments automatically as their texts arrive.");
    expect(rows(screen)).toEqual(["Key copied: done", "Shortcut added: done", "Linked to your account: done", "Automation on: done"]);
    expect(buttons(screen)).toEqual(["Done"]);
  });
});
