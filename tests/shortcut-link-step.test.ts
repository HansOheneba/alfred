import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BalanceTextsOnly, BalanceTextsScreens } from "@/app/onboarding/balance-texts";
import { LINK_POLL_MS, linkStep, nextPhase, SHORTCUTS_GUIDES, watchLinked, type ShortcutStep } from "@/lib/onboarding/balance-texts";

const router = vi.hoisted(() => ({ push: () => undefined, bfcacheId: "visit-1" }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const shownScreen = (markup: string) => {
  const shown = markup.split("<section").filter((section) => /class="screen bt on"/.test(section));
  expect(shown).toHaveLength(1);
  return shown[0];
};
const addSendToAlfred = (link: ShortcutStep) =>
  shownScreen(renderToStaticMarkup(createElement(BalanceTextsScreens, { active: true, guide: "ios27", start: "shortcut", link, onDone: () => undefined })));
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const buttons = (markup: string) => [...markup.matchAll(/<button [^>]*class="btn [^"]*"[^>]*>([^<]*)</g)].map((match) => match[1]);
const rows = (markup: string) =>
  [...markup.matchAll(/<li class="bt-row"><span class="bt-num ([a-z]+)">.*?<b>([^<]*)<\/b>/g)].map(([, state, title]) => `${title}: ${state}`);

describe("Add Send to Alfred", () => {
  it("1a: shows the shortcut to add and one button, with no key to copy", () => {
    const screen = addSendToAlfred("add");
    expect(text(screen)).toContain("Step 1 of 2 Add Send to Alfred Send to Alfred Add Shortcut");
    expect(buttons(screen)).toEqual(["Add the shortcut"]);
    expect(rows(screen)).toEqual([]);
    expect(text(screen)).not.toMatch(/key|paste|copied/i);
  });

  it("1b: once added, offers Link to my account and Add it again, with linking still to do", () => {
    for (const step of ["added", "linking"] as const) {
      const screen = addSendToAlfred(step);
      expect(buttons(screen)).toEqual(["Link to my account", "Add it again"]);
      expect(rows(screen)).toEqual(["Shortcut added: ok", "Linked to your account: waiting"]);
      expect(screen).not.toContain("bt-badge");
      expect(text(screen)).not.toMatch(/key|paste|copied/i);
    }
  });

  it("1c: once linked, ticks both and Next goes on to Make it automatic", () => {
    const screen = addSendToAlfred("linked");
    expect(buttons(screen)).toEqual(["Next"]);
    expect(rows(screen)).toEqual(["Shortcut added: ok", "Linked to your account: ok"]);
    expect(screen).toContain("bt-badge");
    expect(nextPhase("shortcut", SHORTCUTS_GUIDES.ios27)).toBe("automation");
    expect(nextPhase("shortcut", SHORTCUTS_GUIDES["automation-tab"])).toBe("automation");
  });

  it("goes added, then linking on Link to my account, then linked when Alfred hears from the shortcut", () => {
    let step: ShortcutStep = "add";
    step = linkStep(step, "add");
    expect(step).toBe("added");
    step = linkStep(step, "link");
    expect(step).toBe("linking");
    expect(linkStep(step, "add")).toBe("added");
    step = linkStep(step, "linked");
    expect(step).toBe("linked");
    for (const event of ["add", "link"] as const) expect(linkStep(step, event)).toBe("linked");
  });

  it("opens on 1b, checking, when the shortcut comes back with ?linked=1", () => {
    const screen = shownScreen(renderToStaticMarkup(createElement(BalanceTextsOnly, { guide: "ios27", linked: true })));
    expect(screen).toContain('aria-label="Add Send to Alfred"');
    expect(buttons(screen)).toEqual(["Link to my account", "Add it again"]);
    expect(shownScreen(renderToStaticMarkup(createElement(BalanceTextsOnly, { guide: "ios27" })))).toContain('aria-label="Log your balance texts"');
  });

  it("starts over on each new visit from Settings and keeps its place on Back", () => {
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
