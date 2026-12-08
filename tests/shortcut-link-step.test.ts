import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addShortcutWithKey, BalanceTextsOnly, BalanceTextsScreens } from "@/app/onboarding/balance-texts";
import { sendJson } from "@/app/components/ui";
import { LINK_POLL_MS, screenOf, textsStep, watchLinked, type TextsEvent, type TextsPhase } from "@/lib/onboarding/balance-texts";

const router = vi.hoisted(() => ({ push: () => undefined, bfcacheId: "visit-1" }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const shownScreen = (markup: string) => {
  const shown = markup.split("<section").filter((section) => /class="screen bt on"/.test(section));
  expect(shown).toHaveLength(1);
  return shown[0];
};
const screenAt = (start: TextsPhase) =>
  shownScreen(renderToStaticMarkup(createElement(BalanceTextsScreens, { active: true, guide: "ios27", start, onDone: () => undefined })));
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const buttons = (markup: string) => [...markup.matchAll(/<(?:button|a) [^>]*class="btn [^"]*"[^>]*>([^<]*)</g)].map((match) => match[1]);
const rows = (markup: string) =>
  [...markup.matchAll(/<li class="bt-row" data-state="([a-z]+)"[^>]*>.*?<b>([^<]*)<\/b>/g)].map(([, state, title]) => `${title}: ${state}`);
const run = (from: TextsPhase, ...events: TextsEvent[]) => events.reduce(textsStep, from);

describe("Step 1, Add Send to Alfred", () => {
  it("shows the shortcut's tile and name with no drawn Add Shortcut button, step 1 current, and one button", () => {
    const screen = screenAt("add");
    expect(text(screen)).toContain("Step 1 of 3 Add Send to Alfred Send to Alfred");
    expect(screen).not.toContain("bt-ios");
    expect(text(screen)).not.toContain("Add Shortcut ");
    expect(rows(screen)).toEqual(["Add the shortcut: now", "Link to your account: next", "Turn on the automation: next"]);
    expect(buttons(screen)).toEqual(["Add the shortcut"]);
    expect(text(screen)).not.toMatch(/key|paste|copied/i);
  });
});

describe("Step 2, Link to your account", () => {
  it("ticks the shortcut, makes linking current and offers Link to my account and Add it again, while checking too", () => {
    for (const phase of ["link", "linking"] as const) {
      const screen = screenAt(phase);
      expect(text(screen)).toContain("Step 2 of 3 Link to your account");
      expect(rows(screen)).toEqual(["Shortcut added: done", "Link to your account: now", "Turn on the automation: next"]);
      expect(buttons(screen)).toEqual(["Link to my account", "Add it again"]);
      expect(text(screen)).not.toMatch(/key|paste|copied/i);
    }
  });
});

describe("moving through the setup", () => {
  it("goes intro, Step 1, Step 2, checking, then straight to Step 3 once Alfred hears from the shortcut", () => {
    expect(run("intro", "start")).toBe("add");
    expect(run("add", "add")).toBe("link");
    expect(run("link", "link")).toBe("linking");
    expect(run("linking", "linked")).toBe("automation");
    expect(screenOf(run("intro", "start", "add", "link", "linked"))).toBe("automation");
  });

  it("has no linked stop on Step 2: linking and Step 2 are one screen, and Next is gone", () => {
    expect(screenOf("linking")).toBe("link");
    expect(buttons(screenAt("linking"))).not.toContain("Next");
  });

  it("stops checking on Add it again, and hearing from the shortcut counts only while checking", () => {
    expect(run("linking", "add")).toBe("link");
    expect(run("link", "linked")).toBe("link");
    expect(run("add", "linked")).toBe("add");
  });

  it("goes from Step 3 to the video and from the video to You're all set, and nothing skips them", () => {
    expect(run("automation", "show")).toBe("video");
    expect(run("video", "watched")).toBe("done");
    for (const event of ["start", "add", "link", "linked", "watched"] as const) expect(textsStep("automation", event)).toBe("automation");
    for (const event of ["start", "add", "link", "linked", "show", "watched"] as const) expect(textsStep("done", event)).toBe("done");
  });
});

describe("the step outside onboarding", () => {
  it("opens on Step 2, checking, when the shortcut comes back with ?linked=1, and on Step 1 from Home", () => {
    const open = (start?: TextsPhase) => shownScreen(renderToStaticMarkup(createElement(BalanceTextsOnly, { guide: "ios27", start })));
    expect(open("linking")).toContain('aria-label="Link to your account"');
    expect(open("add")).toContain('aria-label="Add Send to Alfred"');
    expect(open()).toContain('aria-label="Log your balance texts"');
  });

  it("starts over on each new visit and keeps its place on Back", () => {
    // Next keeps a left page alive; a new key is a fresh set of screens, the same key keeps them.
    const screensKey = (bfcacheId: string) => {
      router.bfcacheId = bfcacheId;
      const page = BalanceTextsOnly({ guide: "ios27" }) as ReactElement<{ children: ReactElement<{ children: ReactElement }> }>;
      const screens = page.props.children.props.children;
      expect(screens.type).toBe(BalanceTextsScreens);
      return screens.key;
    };
    expect(screensKey("visit-1")).toBe(screensKey("visit-1"));
    expect(screensKey("visit-2")).not.toBe(screensKey("visit-1"));
  });
});

describe("checking for the link", () => {
  class Page extends EventTarget {
    visibilityState: DocumentVisibilityState = "visible";
  }
  let page: Page;
  let answers: boolean[];
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    page = new Page();
    answers = [];
    fetchMock = vi.fn(async () => Response.json({ ok: true, linked: answers.shift() ?? false }));
    vi.stubGlobal("document", page);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks GET /api/bank/token now and every 2 seconds, then stops once linked", async () => {
    answers = [false, false, true];
    const onLinked = vi.fn();
    watchLinked(onLinked);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/bank/token", { cache: "no-store" });
    await vi.advanceTimersByTimeAsync(LINK_POLL_MS);
    expect(onLinked).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(LINK_POLL_MS);
    expect(onLinked).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(LINK_POLL_MS * 5);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(onLinked).toHaveBeenCalledTimes(1);
  });

  it("waits while the page is hidden and checks the moment the person comes back", async () => {
    page.visibilityState = "hidden";
    answers = [true];
    const onLinked = vi.fn();
    watchLinked(onLinked);
    await vi.advanceTimersByTimeAsync(LINK_POLL_MS * 3);
    expect(fetchMock).not.toHaveBeenCalled();
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onLinked).toHaveBeenCalledTimes(1);
  });

  it("checks on focus too, and treats a failed check as not yet", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    answers = [true];
    const onLinked = vi.fn();
    watchLinked(onLinked);
    await vi.advanceTimersByTimeAsync(0);
    expect(onLinked).not.toHaveBeenCalled();
    (window as unknown as EventTarget).dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onLinked).toHaveBeenCalledTimes(1);
  });

  it("stops checking when the screen goes away", async () => {
    const stop = watchLinked(vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(LINK_POLL_MS * 3);
    page.dispatchEvent(new Event("visibilitychange"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Add the shortcut copies the key first", () => {
  const PASTE = 'alfred-link:{"key":"alf_AbC-dEf_0123456789abcdefghijKLMN","account":"0123456789abcdef"}';
  let copied: string[];
  let opened: string[];

  beforeEach(() => {
    copied = [];
    opened = [];
    class Item {
      constructor(readonly parts: Record<string, Promise<Blob>>) {}
    }
    vi.stubGlobal("ClipboardItem", Item);
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.1 Mobile/15E148 Safari/604.1",
      clipboard: { write: async (items: Item[]) => { copied.push(await (await items[0].parts["text/plain"]).text()); } },
    });
    vi.stubGlobal("window", { location: { origin: "https://alfred.example", assign: (url: string) => opened.push(url) }, matchMedia: () => ({ matches: false }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("asks Alfred for a new key, copies what to paste, then opens the shortcut file", async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true, paste: PASTE }));
    vi.stubGlobal("fetch", fetchMock);
    await addShortcutWithKey();
    expect(fetchMock).toHaveBeenCalledWith("/api/bank/token", expect.objectContaining({ method: "POST" }));
    expect(copied).toEqual([PASTE]);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/\.shortcut$/);
  });

  it("from the Home Screen, downloads the file instead of going to it, so Alfred stays on screen", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, paste: PASTE })));
    const clicked: { href: string; download: string }[] = [];
    vi.stubGlobal("document", { createElement: () => { const link = { href: "", download: "", click: () => clicked.push({ href: link.href, download: link.download }) }; return link; } });
    vi.stubGlobal("window", { location: { origin: "https://alfred.example", assign: (url: string) => opened.push(url) }, matchMedia: () => ({ matches: true }) });
    await addShortcutWithKey();
    expect(opened).toEqual([]);
    expect(clicked).toEqual([{ href: "/Send%20to%20Alfred.shortcut", download: "Send to Alfred.shortcut" }]);
    expect(copied).toEqual([PASTE]);
  });

  it("opens nothing and says what Alfred said when it refuses, and other saves on the page still work", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: false, text: "Sign in first." }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ok: true })));
    await expect(addShortcutWithKey()).rejects.toThrow("Sign in first.");
    expect(opened).toEqual([]);
    await expect(sendJson("/api/anything", "POST", {})).resolves.toEqual({ ok: true });
  });
});
