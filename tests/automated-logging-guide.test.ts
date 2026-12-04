import { existsSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { BalanceTextsScreens } from "@/app/onboarding/balance-texts";
import { nextPhase, shortcutsGuideFor, SHORTCUTS_APP, SHORTCUTS_GUIDES, type GuideVersion, type TextsPhase } from "@/lib/onboarding/balance-texts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

/** The one screen a person sees when the step opens on `start`. */
function screenAt(start: TextsPhase, guide: GuideVersion = "ios27", Screens = BalanceTextsScreens) {
  const markup = renderToStaticMarkup(createElement(Screens, { active: true, guide, start, onDone: () => undefined }));
  const shown = markup.split("<section").filter((section) => /class="screen bt on"/.test(section));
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

describe("which Shortcuts steps an iPhone gets", () => {
  it("goes by Safari's own version in Safari", () => {
    expect(shortcutsGuideFor(UA.safari27)).toBe("ios27");
    for (const old of [UA.safari26, UA.safari18, UA.safari17]) expect(shortcutsGuideFor(old)).toBe("automation-tab");
  });

  it("outside Safari, trusts only an iOS number below the frozen 18_6 as old", () => {
    for (const old of [UA.chrome17, UA.homeScreen17]) expect(shortcutsGuideFor(old)).toBe("automation-tab");
    // Edge's Version/18.0 is Edge's own, not the iOS version.
    for (const frozen of [UA.chromeFrozen, UA.edgeFrozen, UA.homeScreenFrozen]) expect(shortcutsGuideFor(frozen)).toBe("ios27");
  });

  it("gives the newest steps when the phone can't be told", () => {
    for (const unknown of ["", null, "Mozilla/5.0 (iPhone)"]) expect(shortcutsGuideFor(unknown)).toBe("ios27");
  });
});

describe("the intro", () => {
  it("says only payment texts reach Alfred, under the three steps and above the buttons", () => {
    for (const guide of ["ios27", "automation-tab"] as const) {
      const screen = screenAt("intro", guide);
      const words = text(screen);
      expect(words).toContain("Only payment texts reach Alfred.Codes, chats and everything else stay on your phone.");
      expect(words.indexOf("Check it works")).toBeLessThan(words.indexOf("Only payment texts reach Alfred."));
      expect(buttons(screen)).toEqual(["Set it up", "Not now"]);
    }
  });
});

describe("Make it automatic", () => {
  it("opens on the video with Open Shortcuts, Show me step by step and I've done it", () => {
    const screen = screenAt("automation");
    expect(text(screen)).toContain("Step 2 of 3");
    expect(text(screen)).toContain("Make it automatic");
    expect(screen).toContain(`<a class="bt-link" href="${SHORTCUTS_APP}">Open Shortcuts`);
    expect(buttons(screen)).toEqual(["Show me step by step", "I've done it"]);
  });

  it("shows the still of the matching Shortcuts app, without a play control while there is no video", () => {
    for (const version of ["ios27", "automation-tab"] as const) {
      const { pictures } = SHORTCUTS_GUIDES[version];
      const screen = screenAt("automation", version);
      expect(screen).not.toContain("<video");
      for (const theme of ["light", "dark"]) {
        expect(screen).toContain(`src="${pictures}/poster-${theme}.png"`);
        expect(existsSync(path.join("public", pictures, `poster-${theme}.png`))).toBe(true);
      }
      const player = screen.match(/<div class="bt-player">.*?<\/div><\/div>/)?.[0] ?? "";
      expect(player).toContain("<img");
      expect(player).not.toMatch(/<button|<video|\bplay\b/i);
    }
  });

  it("plays the video muted, looping and inline once it is added", async () => {
    vi.resetModules();
    vi.doMock("@/lib/onboarding/balance-texts", async (load) => {
      const real = await load<typeof import("@/lib/onboarding/balance-texts")>();
      return { ...real, SHORTCUTS_GUIDES: { ...real.SHORTCUTS_GUIDES, ios27: { ...real.SHORTCUTS_GUIDES.ios27, video: "/guides/automated-logging.mp4" } } };
    });
    const { BalanceTextsScreens: WithVideo } = await import("@/app/onboarding/balance-texts");
    const video = screenAt("automation", "ios27", WithVideo).match(/<video[^>]*>/)?.[0] ?? "";
    expect(video).toContain('src="/guides/automated-logging.mp4"');
    for (const attribute of ["autoPlay", "muted", "loop", "playsInline"]) expect(video).toContain(attribute);
    vi.doUnmock("@/lib/onboarding/balance-texts");
  });

  it("Show me step by step opens the first step; I've done it goes straight to waiting", () => {
    expect(nextPhase("automation", SHORTCUTS_GUIDES.ios27)).toBe("guide-1");
    expect(text(screenAt("guide-1"))).toContain("1 of 7");
    expect(text(screenAt("guide-1", "automation-tab"))).toContain("1 of 6");
    // I've done it keeps today's behaviour: the button sets Waiting directly.
    expect(text(screenAt("waiting"))).toContain("Waiting for your first balance text");
  });
});

describe.each([
  { version: "ios27" as const, titles: ["Tap +", "Tap Automation", "Scroll down and tap Message", "Tap Sender, pick Message", "Type Balance", "Search Send to Alfred, tap it", "Tap ›, turn off Confirm Before Run"] },
  { version: "automation-tab" as const, titles: ["Tap Automation", "Tap +", "Scroll down and tap Message", "Tap Message Contains, type Balance", "Pick Run Immediately, tap Next", "Tap Send to Alfred"] },
])("the step by step guide for $version", ({ version, titles }) => {
  const guide = SHORTCUTS_GUIDES[version];
  const n = titles.length;

  it(`walks through the ${n} Shortcuts actions in order, one per screen`, () => {
    titles.forEach((words, index) => {
      const screen = screenAt(`guide-${index + 1}`, version);
      expect(text(screen)).toContain(`${index + 1} of ${n}`);
      expect(title(screen)).toBe(words);
    });
    expect(guide.steps).toHaveLength(n);
  });

  it("draws each Shortcuts screen in light and dark, with words for people who can't see it", () => {
    guide.steps.forEach((step, index) => {
      const screen = screenAt(`guide-${index + 1}`, version);
      for (const theme of ["light", "dark"]) {
        expect(screen).toContain(`src="${guide.pictures}/${step.picture}-${theme}.png"`);
        expect(existsSync(path.join("public", guide.pictures, `${step.picture}-${theme}.png`))).toBe(true);
      }
      expect(step.alt.length).toBeGreaterThan(20);
      expect(screen).toContain(`alt="${step.alt}"`);
    });
  });

  it("has Next and Open Shortcuts on every screen but the last, where Done goes on to Waiting", () => {
    for (let at = 1; at < n; at++) {
      const here: TextsPhase = `guide-${at}`;
      expect(buttons(screenAt(here, version))).toEqual(["Next", "Open Shortcuts"]);
      expect(nextPhase(here, guide)).toBe(`guide-${at + 1}`);
    }
    const last = screenAt(`guide-${n}`, version);
    expect(buttons(last)).toEqual(["Done", "Open Shortcuts"]);
    expect(last).toContain(`href="${SHORTCUTS_APP}"`);
    expect(nextPhase(`guide-${n}`, guide)).toBe("waiting");
  });
});

it("shows the words to tap in purple", () => {
  expect(screenAt("guide-4").match(/<span class="bt-tap">([^<]*)<\/span>/g)).toEqual(['<span class="bt-tap">Sender</span>', '<span class="bt-tap">Message</span>']);
  expect(screenAt("guide-4", "automation-tab").match(/<span class="bt-tap">([^<]*)<\/span>/g)).toEqual(['<span class="bt-tap">Message Contains</span>', '<span class="bt-tap">Balance</span>']);
});
