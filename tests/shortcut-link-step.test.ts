import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BalanceTextsOnly, BalanceTextsScreens, copyKey, openAddShortcut } from "@/app/onboarding/balance-texts";
import { sendJson } from "@/app/components/ui";
import { LINK_POLL_MS, screenOf, SHORTCUT_ICLOUD, textsStep, watchLinked, type TextsEvent, type TextsPhase } from "@/lib/onboarding/balance-texts";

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

describe("Step 1, Copy your key", () => {
  it("shows the shortcut's tile, Copy your key current of four, and only Copy my key", () => {
    const screen = screenAt("copy");
    expect(text(screen)).toContain("Step 1 of 4 Copy your key Send to Alfred");
    expect(rows(screen)).toEqual(["Copy your key: now", "Add the shortcut: next", "Link to your account: next", "Turn on the automation: next"]);
    expect(buttons(screen)).toEqual(["Copy my key"]);
  });
});

describe("Step 2, Add Send to Alfred", () => {
  it("ticks Key copied, makes adding current, and offers only Add the shortcut", () => {
    const screen = screenAt("add");
    expect(text(screen)).toContain("Step 2 of 4 Add Send to Alfred Send to Alfred");
    expect(screen).not.toContain("bt-ios");
    expect(rows(screen)).toEqual(["Key copied: done", "Add the shortcut: now", "Link to your account: next", "Turn on the automation: next"]);
    expect(buttons(screen)).toEqual(["Add the shortcut"]);
  });
});

describe("Step 3, Link to your account", () => {
  it("ticks the key and the shortcut, makes linking current and offers Link to my account and Add it again, while checking too", () => {
    for (const phase of ["link", "linking"] as const) {
      const screen = screenAt(phase);
      expect(text(screen)).toContain("Step 3 of 4 Link to your account");
      expect(rows(screen)).toEqual(["Key copied: done", "Shortcut added: done", "Link to your account: now", "Turn on the automation: next"]);
      expect(buttons(screen)).toEqual(["Link to my account", "Add it again"]);
    }
  });
});

describe("moving through the setup", () => {
  it("goes intro, copy, add, link, checking, then straight to the automation once Alfred hears from the shortcut", () => {
    expect(run("intro", "start")).toBe("copy");
    expect(run("copy", "copied")).toBe("add");
    expect(run("add", "add")).toBe("link");
    expect(run("link", "link")).toBe("linking");
    expect(run("linking", "linked")).toBe("automation");
    expect(screenOf(run("intro", "start", "copied", "add", "link", "linked"))).toBe("automation");
  });

  it("can't add the shortcut before the key is copied", () => {
    expect(run("copy", "add")).toBe("copy");
    expect(run("intro", "start", "add")).toBe("copy");
  });

  it("has no linked stop on the link step: linking and linking's screen are one, and Next is gone", () => {
    expect(screenOf("linking")).toBe("link");
    expect(buttons(screenAt("linking"))).not.toContain("Next");
  });

  it("goes back to copying a new key on Add it again, and hearing from the shortcut counts only while checking", () => {
    expect(run("linking", "again")).toBe("copy");
    expect(run("link", "again")).toBe("copy");
    expect(run("link", "linked")).toBe("link");
    expect(run("add", "linked")).toBe("add");
  });

  it("goes from the automation to the video, then checks a real text comes through before You're all set, and nothing skips them", () => {
    expect(run("automation", "show")).toBe("video");
    expect(run("video", "watched")).toBe("check");
    expect(run("check", "heard")).toBe("done");
    expect(run("check", "again")).toBe("copy");
    expect(run("check", "show")).toBe("video");
    for (const event of ["start", "copied", "add", "link", "linked", "watched"] as const) expect(textsStep("check", event)).toBe("check");
    expect(run("video", "heard")).toBe("video");
    for (const event of ["start", "copied", "add", "again", "link", "linked", "watched"] as const) expect(textsStep("automation", event)).toBe("automation");
    for (const event of ["start", "copied", "add", "again", "link", "linked", "show", "watched"] as const) expect(textsStep("done", event)).toBe("done");
  });
});

describe("the step outside onboarding", () => {
  it("opens on the link step, checking, when the shortcut comes back with ?linked=1, and on Copy your key from Home", () => {
    const open = (start?: TextsPhase) => shownScreen(renderToStaticMarkup(createElement(BalanceTextsOnly, { guide: "ios27", start })));
    expect(open("linking")).toContain('aria-label="Link to your account"');
    expect(open("copy")).toContain('aria-label="Copy your key"');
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

  it("says once when the phone was turned away with an old key since checking began, and keeps checking", async () => {
    vi.setSystemTime(new Date("2026-12-08T14:00:00Z"));
    const replies = [
      { ok: true, linked: false, rejected: { at: "2026-12-08T13:00:00.000Z", reason: "old_key" } },
      { ok: true, linked: false, rejected: { at: "2026-12-08T14:00:01.000Z", reason: "old_key" } },
      { ok: true, linked: false, rejected: { at: "2026-12-08T14:00:01.000Z", reason: "old_key" } },
      { ok: true, linked: true, rejected: null },
    ];
    fetchMock.mockImplementation(async () => Response.json(replies.shift()));
    const onLinked = vi.fn();
    const onRejected = vi.fn();
    watchLinked(onLinked, onRejected, Date.now());
    await vi.advanceTimersByTimeAsync(0);
    // A turn-away from before this check started isn't news.
    expect(onRejected).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(LINK_POLL_MS * 2);
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(onLinked).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(LINK_POLL_MS);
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

describe("Copy my key, then Add the shortcut", () => {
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

  it("Copy my key asks Alfred for a new key and copies what to paste, opening nothing", async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true, paste: PASTE }));
    vi.stubGlobal("fetch", fetchMock);
    await copyKey();
    expect(fetchMock).toHaveBeenCalledWith("/api/bank/token", expect.objectContaining({ method: "POST" }));
    expect(copied).toEqual([PASTE]);
    expect(opened).toEqual([]);
  });

  it("Add the shortcut opens the iCloud link, in Safari and from the Home Screen, and makes no key", () => {
    for (const homeScreen of [false, true]) {
      opened = [];
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      vi.stubGlobal("window", { location: { origin: "https://alfred.example", assign: (url: string) => opened.push(url) }, matchMedia: () => ({ matches: homeScreen }) });
      openAddShortcut();
      expect(opened).toEqual([SHORTCUT_ICLOUD.url]);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it("copies nothing and says what Alfred said when it refuses, and other saves on the page still work", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: false, text: "Sign in first." }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ok: true })));
    await expect(copyKey()).rejects.toThrow("Sign in first.");
    expect(copied).toEqual([]);
    await expect(sendJson("/api/anything", "POST", {})).resolves.toEqual({ ok: true });
  });
});
