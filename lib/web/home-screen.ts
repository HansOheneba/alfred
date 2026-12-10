export type PhoneBrowser =
  | "ios-safari"
  | "ios-chrome"
  | "ios-edge"
  | "ios-firefox"
  | "ios-other"
  | "ios-in-app"
  | "android-chrome"
  | "android-samsung"
  | "android-firefox"
  | "android-edge"
  | "android-opera"
  | "android-other"
  | "android-in-app";

export type DeviceHints = {
  userAgent: string;
  standalone?: boolean;
};

const IN_APP = /\b(FBAN|FBAV|FB_IAB|Instagram|Line\/|Twitter|LinkedInApp|Snapchat|TikTok|musical_ly|BytedanceWebview|Pinterest|WhatsApp|GSA\/|MicroMessenger|KAKAOTALK)\b|; wv\)/i;

export function phoneBrowser({ userAgent: ua, standalone }: DeviceHints): PhoneBrowser | null {
  if (standalone) return null;
  if (/\b(iPhone|iPod)\b/.test(ua)) {
    if (IN_APP.test(ua)) return "ios-in-app";
    if (/\bCriOS\//.test(ua)) return "ios-chrome";
    if (/\bEdgiOS\//.test(ua)) return "ios-edge";
    if (/\bFxiOS\//.test(ua)) return "ios-firefox";
    if (/\b(OPiOS|OPT|DuckDuckGo|Ddg|YaBrowser|GSA|Mercury|Focus|Coast)\//.test(ua)) return "ios-other";
    return /\bVersion\/[\d.]+.*\bSafari\//.test(ua) ? "ios-safari" : "ios-in-app";
  }
  if (/\bAndroid\b/.test(ua) && /\bMobile\b/.test(ua)) {
    if (IN_APP.test(ua)) return "android-in-app";
    if (/\bSamsungBrowser\//.test(ua)) return "android-samsung";
    if (/\bFirefox\//.test(ua)) return "android-firefox";
    if (/\bEdgA\//.test(ua)) return "android-edge";
    if (/\b(OPR|OPX|Opera)\//.test(ua)) return "android-opera";
    if (/\b(UCBrowser|YaBrowser|MiuiBrowser|HuaweiBrowser|HeyTapBrowser|VivoBrowser|DuckDuckGo|Silk)\//.test(ua)) return "android-other";
    if (/\bChrome\/[\d.]+ Mobile/.test(ua)) return "android-chrome";
    return "android-other";
  }
  return null;
}

export function isIos(browser: PhoneBrowser): boolean {
  return browser.startsWith("ios-");
}

export function safariMajor(userAgent: string): number {
  const match = /\bVersion\/(\d+)/.exec(userAgent);
  return match ? Number(match[1]) : 0;
}

export type GuideSeg = string | { strong: string };
export type GuideIcon = "share" | "dots-three" | "dots-three-vertical" | "list" | "plus-square" | "check" | "compass";
export type GuideStep = { icon: GuideIcon; text: GuideSeg[] };
export type HomeScreenGuide = {
  browser: PhoneBrowser;
  bar: "top" | "bottom";
  button: GuideIcon;
  menuItem: string;
  confirm: string;
  sheet?: "share";
  openIn?: "Safari" | "Chrome";
  steps: GuideStep[];
};

const s = (text: string) => ({ strong: text });

export function homeScreenGuide(browser: PhoneBrowser, userAgent = ""): HomeScreenGuide {
  const iosAdd: GuideStep[] = [
    { icon: "plus-square", text: ["Scroll down and choose ", s("Add to Home Screen")] },
    { icon: "check", text: ["Tap ", s("Add")] },
  ];
  const ios = (bar: "top" | "bottom", first: GuideStep, button: GuideIcon = "share"): HomeScreenGuide => ({ browser, bar, button, menuItem: "Add to Home Screen", confirm: "Add", sheet: "share", steps: [first, ...iosAdd] });
  switch (browser) {
    case "ios-safari":
      return safariMajor(userAgent) >= 26
        ? ios("bottom", { icon: "dots-three", text: ["Tap ", s("•••"), " then ", s("Share")] }, "dots-three")
        : ios("bottom", { icon: "share", text: ["Tap ", s("Share")] });
    case "ios-chrome":
    case "ios-firefox":
      return ios("top", { icon: "share", text: ["Tap ", s("Share"), " by the address"] });
    case "ios-edge":
      return ios("bottom", { icon: "dots-three", text: ["Tap ", s("•••"), " then ", s("Share")] }, "dots-three");
    case "ios-other":
      return ios("bottom", { icon: "share", text: ["Tap ", s("Share")] });
    case "ios-in-app":
      return { ...ios("bottom", { icon: "share", text: ["Tap ", s("Share")] }), openIn: "Safari", steps: [{ icon: "compass", text: ["Open Alfred in ", s("Safari")] }, { icon: "share", text: ["Tap ", s("Share")] }, iosAdd[0]] };
    case "android-chrome":
      return { browser, bar: "top", button: "dots-three-vertical", menuItem: "Add to home screen", confirm: "Install", steps: [
        { icon: "dots-three-vertical", text: ["Tap ", s("⋮"), " at the top"] },
        { icon: "plus-square", text: ["Choose ", s("Add to home screen")] },
        { icon: "check", text: ["Tap ", s("Install")] },
      ] };
    case "android-samsung":
      return { browser, bar: "bottom", button: "list", menuItem: "Add page to", confirm: "Add", steps: [
        { icon: "list", text: ["Tap ", s("≡"), " at the bottom"] },
        { icon: "plus-square", text: ["Choose ", s("Add page to"), " then ", s("Home screen")] },
        { icon: "check", text: ["Tap ", s("Add")] },
      ] };
    case "android-firefox":
      return { browser, bar: "top", button: "dots-three-vertical", menuItem: "Add to Home screen", confirm: "Add", steps: [
        { icon: "dots-three-vertical", text: ["Tap ", s("⋮")] },
        { icon: "plus-square", text: ["Choose ", s("Add to Home screen")] },
        { icon: "check", text: ["Tap ", s("Add")] },
      ] };
    case "android-edge":
      return { browser, bar: "bottom", button: "dots-three", menuItem: "Add to phone", confirm: "Install", steps: [
        { icon: "dots-three", text: ["Tap ", s("•••"), " at the bottom"] },
        { icon: "plus-square", text: ["Choose ", s("Add to phone")] },
        { icon: "check", text: ["Tap ", s("Install")] },
      ] };
    case "android-opera":
      return { browser, bar: "top", button: "dots-three-vertical", menuItem: "Add to", confirm: "Add", steps: [
        { icon: "dots-three-vertical", text: ["Tap ", s("⋮")] },
        { icon: "plus-square", text: ["Choose ", s("Add to"), " then ", s("Home screen")] },
        { icon: "check", text: ["Tap ", s("Add")] },
      ] };
    case "android-other":
      return { browser, bar: "top", button: "dots-three-vertical", menuItem: "Add to home screen", confirm: "Add", steps: [
        { icon: "dots-three-vertical", text: ["Open the browser menu"] },
        { icon: "plus-square", text: ["Choose ", s("Add to home screen")] },
        { icon: "check", text: ["Tap ", s("Add")] },
      ] };
    case "android-in-app":
      return { browser, bar: "top", button: "dots-three-vertical", menuItem: "Add to home screen", confirm: "Install", openIn: "Chrome", steps: [
        { icon: "compass", text: ["Open Alfred in ", s("Chrome")] },
        { icon: "dots-three-vertical", text: ["Tap ", s("⋮"), " at the top"] },
        { icon: "plus-square", text: ["Choose ", s("Add to home screen")] },
      ] };
  }
}
