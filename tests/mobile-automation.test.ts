import { describe, expect, it } from "vitest";

import { automationState, setupRoute, type AutomationStatus } from "../apps/mobile/modules/log-with-alfred/state";

const status = (over: Partial<AutomationStatus>): AutomationStatus => ({ hasKey: true, hasRun: true, lastRun: { at: 1, result: "sent" }, pending: 0, ...over });
const link = "https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef";

describe("payment texts on the phone", () => {
  it("is not set up until it has a key and the automation has run", () => {
    expect(automationState(status({ hasKey: false })).state).toBe("not-set-up");
    expect(automationState(status({ hasRun: false, lastRun: null })).state).toBe("not-set-up");
  });

  it("stays on while a text waits for a network, or after signing back in", () => {
    expect(automationState(status({ lastRun: { at: 1, result: "waiting" }, pending: 2 }))).toEqual({ state: "on", lastRun: { at: 1, result: "waiting" }, pending: 2 });
    expect(automationState(status({ lastRun: null })).state).toBe("on");
    expect(automationState(status({ lastRun: { at: 1, result: "skipped" } })).state).toBe("on");
  });

  it("says which problem it has", () => {
    expect(automationState(status({ lastRun: { at: 1, result: "key_rejected" } }))).toMatchObject({ state: "problem", problem: "old-key" });
    expect(automationState(status({ lastRun: { at: 1, result: "empty" } }))).toMatchObject({ state: "problem", problem: "no-message" });
  });

  it("offers the shared link only on iOS 27 or later, and only a real one", () => {
    expect(setupRoute({ iosVersion: 27, link, currency: "GHS" })).toEqual({ kind: "link", url: link });
    for (const [iosVersion, given] of [[26, link], [27, undefined], [27, ""], [28, "https://example.test/shortcut"]] as const) {
      const route = setupRoute({ iosVersion, link: given, currency: "GHS" });
      expect(route.kind).toBe("steps");
      if (route.kind === "steps") {
        expect(route.steps).toHaveLength(iosVersion === 26 ? 3 : 2);
        expect(route.steps.join(" ")).toContain("GHS");
      }
    }
  });
});
