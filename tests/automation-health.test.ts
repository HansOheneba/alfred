import { describe, expect, it } from "vitest";

import { automationHealth, HEALTH_FIX, TRIGGER_WORD, type HealthSignals } from "@/lib/bank/automation-health";
import { healthSince } from "@/lib/onboarding/balance-texts";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 9, 19, minute)).toISOString();
const base: HealthSignals = { hasKey: true, lastUsedAt: null, lastEmptyAt: null, lastRejectedAt: null, lastTextAt: null };

describe("how far the iPhone automation has got", () => {
  it("is not set up without a key, and not linked until the phone has used it", () => {
    expect(automationHealth({ ...base, hasKey: false })).toBe("not_set_up");
    expect(automationHealth(base)).toBe("not_linked");
  });

  it("waits after linking, and works once a real text comes through", () => {
    expect(automationHealth({ ...base, lastUsedAt: at(1) })).toBe("waiting");
    expect(automationHealth({ ...base, lastUsedAt: at(5), lastTextAt: at(5) })).toBe("working");
  });

  it("says the automation sends no text when it ran empty after the last real text", () => {
    // Hans's phone on 8 Dec: linked, then one run that arrived empty, and nothing else.
    expect(automationHealth({ ...base, lastUsedAt: at(2), lastEmptyAt: at(2) })).toBe("no_text");
    expect(automationHealth({ ...base, lastUsedAt: at(9), lastEmptyAt: at(9), lastTextAt: at(4) })).toBe("no_text");
    expect(automationHealth({ ...base, lastUsedAt: at(9), lastEmptyAt: at(4), lastTextAt: at(9) })).toBe("working");
  });

  it("says the phone used an old key when it was turned away after it last got through", () => {
    expect(automationHealth({ ...base, lastRejectedAt: at(3) })).toBe("old_key");
    expect(automationHealth({ ...base, lastUsedAt: at(2), lastTextAt: at(2), lastRejectedAt: at(3) })).toBe("old_key");
    expect(automationHealth({ ...base, lastUsedAt: at(4), lastTextAt: at(4), lastRejectedAt: at(3) })).toBe("working");
  });

  it("has a fix for each problem, naming the setting to change", () => {
    expect(HEALTH_FIX.no_text?.fix).toContain("Shortcut Input");
    expect(HEALTH_FIX.no_text?.fix).toContain("Run Immediately");
    expect(HEALTH_FIX.old_key?.fix).toContain("Replace");
    expect(TRIGGER_WORD).toBe("GHS");
  });
});

describe("setup's check counts only what happened since it began", () => {
  const since = Date.parse(at(10));
  it("ignores an empty run, a refusal or a text from before", () => {
    expect(healthSince({ ...base, lastUsedAt: at(5), lastEmptyAt: at(5), lastRejectedAt: at(4), lastTextAt: at(3) }, since)).toBe("waiting");
  });

  it("says Got it only for a text that came through now", () => {
    expect(healthSince({ ...base, lastUsedAt: at(12), lastTextAt: at(12) }, since)).toBe("working");
    expect(healthSince({ ...base, lastUsedAt: at(12), lastEmptyAt: at(12) }, since)).toBe("no_text");
  });
});
