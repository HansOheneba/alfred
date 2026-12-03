import { describe, expect, it } from "vitest";

import { homeScreenGuide, phoneBrowser, type PhoneBrowser } from "@/lib/web/home-screen";

const UA = {
  iosSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  iosChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1",
  iosEdge: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/138.3351.83 Mobile/15E148 Safari/605.1.15",
  iosFirefox: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/141.0 Mobile/15E148 Safari/605.1.15",
  iosDuckDuckGo: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15",
  iosInstagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 389.0.0.29.87 (iPhone15,3; iOS 18_5; en_GB; en; scale=3.00; 1290x2796; 123)",
  iosFacebook: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/512.0.0.41.95;FBBV/1;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS;FBSV/18.5]",
  iosGmailWebView: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  iosGoogleApp: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/380.0.775006399 Mobile/15E148 Safari/604.1",
  iPadOs: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  iPadOld: "Mozilla/5.0 (iPad; CPU OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1",
  androidChrome: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
  androidSamsung: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 15; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0",
  androidEdge: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36 EdgA/138.0.3351.83",
  androidOpera: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36 OPR/90.0.4800.0",
  androidWebView: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36",
  androidInstagram: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36 Instagram 389.0.0.29.87 Android",
  androidTablet: "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
  macChrome: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
  windowsEdge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0",
  linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:141.0) Gecko/20100101 Firefox/141.0",
};

describe("phoneBrowser", () => {
  it.each([
    ["iosSafari", "ios-safari"],
    ["iosChrome", "ios-chrome"],
    ["iosEdge", "ios-edge"],
    ["iosFirefox", "ios-firefox"],
    ["iosDuckDuckGo", "ios-other"],
    ["iosInstagram", "ios-in-app"],
    ["iosFacebook", "ios-in-app"],
    ["iosGmailWebView", "ios-in-app"],
    ["iosGoogleApp", "ios-in-app"],
    ["androidChrome", "android-chrome"],
    ["androidSamsung", "android-samsung"],
    ["androidFirefox", "android-firefox"],
    ["androidEdge", "android-edge"],
    ["androidOpera", "android-opera"],
    ["androidWebView", "android-in-app"],
    ["androidInstagram", "android-in-app"],
  ] as const)("%s is %s", (name, expected) => {
    expect(phoneBrowser({ userAgent: UA[name] })).toBe(expected);
  });

  it.each(["macChrome", "windowsEdge", "linuxFirefox", "iPadOs", "iPadOld", "androidTablet"] as const)("shows nothing on %s", (name) => {
    expect(phoneBrowser({ userAgent: UA[name] })).toBeNull();
  });

  it("shows nothing once Alfred runs from the home screen", () => {
    expect(phoneBrowser({ userAgent: UA.iosSafari, standalone: true })).toBeNull();
    expect(phoneBrowser({ userAgent: UA.androidChrome, standalone: true })).toBeNull();
  });
});

const plain = (guide: ReturnType<typeof homeScreenGuide>) => guide.steps.map((step) => step.text.map((seg) => (typeof seg === "string" ? seg : seg.strong)).join(""));

describe("homeScreenGuide", () => {
  const all: PhoneBrowser[] = ["ios-safari", "ios-chrome", "ios-edge", "ios-firefox", "ios-other", "ios-in-app", "android-chrome", "android-samsung", "android-firefox", "android-edge", "android-opera", "android-other", "android-in-app"];

  it.each(all)("gives %s three steps", (browser) => {
    expect(homeScreenGuide(browser).steps).toHaveLength(3);
  });

  it("sends Safari 26 through ••• and older Safari straight to Share", () => {
    const safari26 = UA.iosSafari.replace("Version/18.5", "Version/26.1");
    expect(plain(homeScreenGuide("ios-safari", safari26))).toEqual(["Tap ••• then Share", "Scroll down and choose Add to Home Screen", "Tap Add"]);
    expect(plain(homeScreenGuide("ios-safari", UA.iosSafari))).toEqual(["Tap Share", "Scroll down and choose Add to Home Screen", "Tap Add"]);
  });

  it("shows iPhone's share sheet rising from the bottom, with Add to Home Screen further down it", () => {
    for (const browser of ["ios-safari", "ios-chrome", "ios-firefox", "ios-edge", "ios-other"] as const) {
      const guide = homeScreenGuide(browser);
      expect(guide.sheet).toBe("share");
      expect(plain(guide)[1]).toBe("Scroll down and choose Add to Home Screen");
    }
    expect(plain(homeScreenGuide("ios-chrome"))[0]).toBe("Tap Share by the address");
    expect(homeScreenGuide("android-chrome").sheet).toBeUndefined();
  });

  it("uses each Android browser's own menu", () => {
    expect(plain(homeScreenGuide("android-chrome"))).toEqual(["Tap ⋮ at the top", "Choose Add to home screen", "Tap Install"]);
    expect(plain(homeScreenGuide("android-samsung"))).toEqual(["Tap ≡ at the bottom", "Choose Add page to then Home screen", "Tap Add"]);
    expect(plain(homeScreenGuide("android-firefox"))).toEqual(["Tap ⋮", "Choose Add to Home screen", "Tap Add"]);
  });

  it("sends people in another app's browser to the phone's own browser first", () => {
    expect(homeScreenGuide("ios-in-app").openIn).toBe("Safari");
    expect(homeScreenGuide("android-in-app").openIn).toBe("Chrome");
    expect(plain(homeScreenGuide("ios-in-app"))[0]).toBe("Open Alfred in Safari");
    expect(homeScreenGuide("ios-safari").openIn).toBeUndefined();
  });
});
