import { describe, expect, it } from "vitest";

import { pushPlatform } from "@/lib/notifications/platform";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
// Alfred opened from an iPhone's Home Screen: no Safari token, still an iPhone.
const IPHONE_HOME_SCREEN = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";

describe("which phone a notification subscription is on", () => {
  it("is an iPhone or an Android phone only when the browser says so", () => {
    expect(pushPlatform(IPHONE)).toBe("iphone");
    expect(pushPlatform(IPHONE_HOME_SCREEN)).toBe("iphone");
    expect(pushPlatform(ANDROID)).toBe("android");
  });

  it("counts computers, tablets and unknown browsers as neither", () => {
    for (const ua of [MAC, IPAD, ANDROID_TABLET, "", null, undefined]) expect(pushPlatform(ua)).toBe("other");
  });
});
