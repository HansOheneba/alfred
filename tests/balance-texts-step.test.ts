import { describe, expect, it } from "vitest";

import { afterSave, afterTexts, showsBalanceTexts } from "@/lib/onboarding/balance-texts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";

describe("where Connect balance texts shows", () => {
  it("shows on an iPhone only, and only while bank texts are on", () => {
    expect(showsBalanceTexts(IPHONE, true)).toBe(true);
    expect(showsBalanceTexts(IPHONE, false)).toBe(false);
    for (const other of [IPAD, ANDROID, MAC, "", null]) expect(showsBalanceTexts(other, true)).toBe(false);
  });

  it("comes right after the answers are saved, before the home screen steps", () => {
    expect(afterSave({ balanceTexts: true, homeScreen: true })).toBe("texts");
    expect(afterSave({ balanceTexts: false, homeScreen: true })).toBe("home");
    expect(afterSave({ balanceTexts: false, homeScreen: false })).toBe("first");
  });

  it("can be skipped: leaving it goes on to the rest of onboarding", () => {
    expect(afterTexts({ homeScreen: true })).toBe("home");
    expect(afterTexts({ homeScreen: false })).toBe("first");
  });
});

