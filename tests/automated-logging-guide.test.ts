import { existsSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { BalanceTextsScreens } from "@/app/onboarding/balance-texts";
import { GUIDE_PICTURES, GUIDE_STEPS, nextPhase, SHORTCUTS_APP, type TextsPhase } from "@/lib/onboarding/balance-texts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

/** The one screen a person sees when the step opens on `start`. */
function screenAt(start: TextsPhase, Screens = BalanceTextsScreens) {
  const markup = renderToStaticMarkup(createElement(Screens, { active: true, start, onDone: () => undefined }));
  const shown = markup.split("<section").filter((section) => /class="screen bt on"/.test(section));
  expect(shown).toHaveLength(1);
  return shown[0];
}
const text = (markup: string) => markup.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");
const buttons = (markup: string) => [...markup.matchAll(/<(?:button|a) [^>]*class="btn [^"]*"[^>]*>([^<]*)</g)].map((match) => match[1].replace(/&#x27;/g, "'"));

describe("Make it automatic", () => {
  it("opens on the video with Open Shortcuts, Show me step by step and I've done it", () => {
    const screen = screenAt("automation");
    expect(text(screen)).toContain("Step 2 of 3");
    expect(text(screen)).toContain("Make it automatic");
    expect(screen).toContain(`<a class="bt-link" href="${SHORTCUTS_APP}">Open Shortcuts`);
    expect(buttons(screen)).toEqual(["Show me step by step", "I've done it"]);
  });

  it("shows the still without a play control while there is no video", () => {
    const screen = screenAt("automation");
    expect(screen).not.toContain("<video");
    expect(screen).toContain(`src="${GUIDE_PICTURES}/poster-light.png"`);
    expect(screen).toContain(`src="${GUIDE_PICTURES}/poster-dark.png"`);
    const player = screen.match(/<div class="bt-player">.*?<\/div><\/div>/)?.[0] ?? "";
    expect(player).toContain("<img");
    expect(player).not.toMatch(/<button|<video|\bplay\b/i);
  });

  it("plays the video muted, looping and inline once it is added", async () => {
    vi.resetModules();
    vi.doMock("@/lib/onboarding/balance-texts", async (load) => ({ ...await load<typeof import("@/lib/onboarding/balance-texts")>(), GUIDE_VIDEO: "/guides/automated-logging.mp4" }));
    const { BalanceTextsScreens: WithVideo } = await import("@/app/onboarding/balance-texts");
    const video = screenAt("automation", WithVideo).match(/<video[^>]*>/)?.[0] ?? "";
    expect(video).toContain('src="/guides/automated-logging.mp4"');
    for (const attribute of ["autoPlay", "muted", "loop", "playsInline"]) expect(video).toContain(attribute);
    vi.doUnmock("@/lib/onboarding/balance-texts");
  });

  it("Show me step by step opens the first of six screens; I've done it goes straight to waiting", () => {
    expect(nextPhase("automation")).toBe("guide-1");
    expect(text(screenAt("guide-1"))).toContain("1 of 6");
    // I've done it keeps today's behaviour: the button sets Waiting directly.
    expect(text(screenAt("waiting"))).toContain("Waiting for your first balance text");
  });
});

describe("the step by step guide", () => {
  const titles = ["Tap Automation", "Tap +", "Scroll down and tap Message", "Tap Message Contains, type Balance", "Pick Run Immediately, tap Next", "Tap Send to Alfred"];

  it("walks through the six Shortcuts actions in order, one per screen", () => {
    titles.forEach((title, index) => {
      const screen = screenAt(`guide-${index + 1}` as TextsPhase);
      expect(text(screen)).toContain(`${index + 1} of 6`);
      expect(text(screen.match(/<h2>.*<\/h2>/)?.[0] ?? "")).toBe(title);
    });
  });

  it("shows the words to tap in purple", () => {
    expect(screenAt("guide-4").match(/<span class="bt-tap">([^<]*)<\/span>/g)).toEqual(['<span class="bt-tap">Message Contains</span>', '<span class="bt-tap">Balance</span>']);
  });

  it("draws each Shortcuts screen in light and dark, with words for people who can't see it", () => {
    GUIDE_STEPS.forEach((step, index) => {
      const screen = screenAt(`guide-${index + 1}` as TextsPhase);
      for (const theme of ["light", "dark"]) {
        expect(screen).toContain(`src="${GUIDE_PICTURES}/${step.picture}-${theme}.png"`);
        expect(existsSync(path.join("public", GUIDE_PICTURES, `${step.picture}-${theme}.png`))).toBe(true);
      }
      expect(step.alt.length).toBeGreaterThan(20);
      expect(screen).toContain(`alt="${step.alt}"`);
    });
    for (const theme of ["light", "dark"]) expect(existsSync(path.join("public", GUIDE_PICTURES, `poster-${theme}.png`))).toBe(true);
  });

  it("has Next and Open Shortcuts on every screen but the last, where Done goes on to Waiting", () => {
    for (let n = 1; n <= 5; n++) {
      const here = `guide-${n}` as TextsPhase;
      expect(buttons(screenAt(here))).toEqual(["Next", "Open Shortcuts"]);
      expect(nextPhase(here)).toBe(`guide-${n + 1}`);
    }
    const last = screenAt("guide-6");
    expect(buttons(last)).toEqual(["Done", "Open Shortcuts"]);
    expect(last).toContain(`href="${SHORTCUTS_APP}"`);
    expect(nextPhase("guide-6")).toBe("waiting");
  });
});
