import { phoneBrowser, safariMajor, type DeviceHints } from "@/lib/web/home-screen";

/** The made-up text "Text myself a test" fills in. The person sends it to their own number; no money moves. */
export const SAMPLE_TEXT = "Payment received for GHS 1.00 from Alfred Test. Current Balance: GHS 1.00. Transaction ID: 0000000000";
export const SAMPLE_TEXT_HREF = `sms:&body=${encodeURIComponent(SAMPLE_TEXT)}`;
/** The file's name is the name the shortcut imports as. */
export const SHORTCUT_FILE = "/Send%20to%20Alfred.shortcut";
/**
 * The shortcut shared from iCloud, which opens in any browser, keyed by the Alfred host it sends to.
 * Each build points at one host, so a host without its own link gets the file instead.
 */
const SHORTCUT_ICLOUD_URLS: Readonly<Record<string, string>> = {
  "alfred-staging.designtechie.com": "https://www.icloud.com/shortcuts/b1601cf1138c422583ba25836b12ee51",
};
export function shortcutIcloudUrl(host: string): string | null {
  return SHORTCUT_ICLOUD_URLS[host.replace(/^app\./, "")] ?? null;
}
export const SHORTCUTS_APP = "shortcuts://";

/**
 * Where "Add the shortcut" goes. Only Safari hands a .shortcut file to the Shortcuts app; Chrome and the
 * other iPhone browsers save it to Files, where it does nothing. From those, open the same file in Safari.
 */
export function shortcutFileHref(origin: string, hints: DeviceHints): string {
  const browser = phoneBrowser(hints);
  return browser?.startsWith("ios-") && browser !== "ios-safari" ? `x-safari-${origin}${SHORTCUT_FILE}` : SHORTCUT_FILE;
}

/** Balance texts reach Alfred through an iPhone Shortcut, so only an iPhone gets the step, and only while bank texts are on. */
export function showsBalanceTexts(userAgent: string | null, bankTextsOn: boolean): boolean {
  return bankTextsOn && /\biPhone\b/.test(userAgent ?? "");
}

/** Where onboarding goes once the answers are saved: balance texts first on an iPhone, then the home screen steps on a phone. */
export function afterSave({ balanceTexts, homeScreen }: { balanceTexts: boolean; homeScreen: boolean }): "texts" | "home" | "first" {
  return balanceTexts ? "texts" : afterTexts({ homeScreen });
}

/** Not now, Wait for a real one and Continue all leave the step the same way. */
export function afterTexts({ homeScreen }: { homeScreen: boolean }): "home" | "first" {
  return homeScreen ? "home" : "first";
}

type GuideStep = { title: readonly string[]; picture: string; alt: string; width: number; height: number };
/**
 * How to turn on the automation. Drawings of the Shortcuts screens are `${pictures}/${picture}-light.png` and `-dark.png`;
 * `poster` is the video's still, shown on its own while `video` is null.
 */
export type ShortcutsGuide = { pictures: string; video: string | null; steps: readonly GuideStep[] };

/**
 * One Shortcuts action per screen. The title's odd parts are the words to tap, shown in purple.
 * iOS 26 and older start from the Automation tab; iOS 27 has no tab, so the automation starts from a new shortcut.
 */
export type GuideVersion = "automation-tab" | "ios27";
export const SHORTCUTS_GUIDES: Record<GuideVersion, ShortcutsGuide> = {
  "automation-tab": {
    pictures: "/guides/automated-logging",
    video: null,
    steps: [
      { title: ["Tap ", "Automation"], picture: "step-1", width: 350, height: 551, alt: "The Shortcuts app with Automation circled in the bar at the bottom" },
      { title: ["Tap ", "+"], picture: "step-2", width: 350, height: 551, alt: "The Automation screen in Shortcuts with the + button circled at the top right" },
      { title: ["Scroll down and tap ", "Message"], picture: "step-3", width: 350, height: 517, alt: "The New Automation list in Shortcuts with Message circled" },
      { title: ["Tap ", "Message Contains", ", type ", "Balance"], picture: "step-4", width: 350, height: 517, alt: "Message Contains circled first, then Balance typed in the box that opens" },
      { title: ["Pick ", "Run Immediately", ", tap ", "Next"], picture: "step-5", width: 350, height: 517, alt: "Run Immediately ticked first, then Next circled at the top right" },
      { title: ["Tap ", "Send to Alfred"], picture: "step-6", width: 350, height: 551, alt: "The list of your shortcuts with Send to Alfred circled" },
    ],
  },
  ios27: {
    pictures: "/guides/automated-logging/ios27",
    video: null,
    steps: [
      { title: ["Tap ", "+"], picture: "step-1", width: 350, height: 551, alt: "The Shortcuts home screen with the + button circled at the bottom" },
      { title: ["Tap ", "Automation"], picture: "step-2", width: 350, height: 551, alt: "A new shortcut with Automation circled, the first choice in the sheet below" },
      { title: ["Scroll down and tap ", "Message"], picture: "step-3", width: 350, height: 517, alt: "The Automation list in Shortcuts with Message circled under Communication" },
      { title: ["Tap ", "Sender", ", pick ", "Message"], picture: "step-4", width: 350, height: 551, alt: "Sender circled first, then Message circled in the menu that opens" },
      { title: ["Type ", "Balance"], picture: "step-5", width: 350, height: 551, alt: "The automation reading Message contains Balance, with Balance circled" },
      { title: ["Search ", "Send to Alfred", ", tap\u00a0it"], picture: "step-6", width: 350, height: 517, alt: "Send to Alfred typed in the search box first, then the Send to Alfred result circled" },
      { title: ["Tap ", "›", ", turn off ", "Confirm Before Run"], picture: "step-7", width: 350, height: 517, alt: "The arrow by where circled first, then Confirm Before Run turned off, then the back button circled" },
    ],
  },
};

/** The oldest iOS whose Shortcuts app has no Automation tab. */
const NO_AUTOMATION_TAB = 27;
/** Safari on iOS 26 and later says "iPhone OS 18_6" whatever the real version is. */
const FROZEN_OS: [number, number] = [18, 6];

/**
 * Which guide matches this iPhone. Safari's `Version/NN` is the iOS version, so it decides in Safari.
 * Elsewhere (Chrome, Edge's own stale Version token, Alfred on the Home Screen) the OS number may be the frozen 18_6:
 * only a number clearly below that is trusted as old. Anything else gets the newest guide.
 */
export function shortcutsGuideFor(userAgent: string | null): GuideVersion {
  const ua = userAgent ?? "";
  if (phoneBrowser({ userAgent: ua }) === "ios-safari") return safariMajor(ua) >= NO_AUTOMATION_TAB ? "ios27" : "automation-tab";
  const os = /\biPhone OS (\d+)_(\d+)/.exec(ua);
  if (!os) return "ios27";
  const [major, minor] = [Number(os[1]), Number(os[2])];
  const belowFrozen = major < FROZEN_OS[0] || (major === FROZEN_OS[0] && minor < FROZEN_OS[1]);
  return belowFrozen ? "automation-tab" : "ios27";
}

export type TextsPhase = "intro" | "shortcut" | "automation" | `guide-${number}` | "waiting" | "connected";

/** The screens of the step, in order. Make it automatic is a video, then one screen per Shortcuts action. */
export function textsPhases(guide: ShortcutsGuide): TextsPhase[] {
  return ["intro", "shortcut", "automation", ...guide.steps.map((_, index): TextsPhase => `guide-${index + 1}`), "waiting", "connected"];
}

/**
 * Step 1, Add Send to Alfred: add the shortcut, then link it to the account.
 * `linking` looks like `added` but checks with Alfred until the shortcut has brought the key back.
 */
export type ShortcutStep = "add" | "added" | "linking" | "linked";
/** Add the shortcut and Add it again, Link to my account, and Alfred hearing from the shortcut. */
export type LinkEvent = "add" | "link" | "linked";
const AFTER: Record<LinkEvent, ShortcutStep> = { add: "added", link: "linking", linked: "linked" };

export function linkStep(step: ShortcutStep, event: LinkEvent): ShortcutStep {
  return step === "linked" ? step : AFTER[event];
}

export const LINK_POLL_MS = 2000;

async function isLinked(): Promise<boolean> {
  try {
    const response = await fetch("/api/bank/token", { cache: "no-store" });
    const result = (await response.json()) as { ok?: boolean; linked?: boolean };
    return result.ok === true && result.linked === true;
  } catch {
    return false;
  }
}

/**
 * Asks Alfred whether the shortcut has linked: now, every LINK_POLL_MS while the page shows, and whenever
 * the person comes back to it from Shortcuts. Calls onLinked once, then stops. Returns stop.
 */
export function watchLinked(onLinked: () => void): () => void {
  let stopped = false;
  let checking = false;
  const check = async () => {
    if (stopped || checking || document.visibilityState === "hidden") return;
    checking = true;
    const linked = await isLinked();
    checking = false;
    if (!linked || stopped) return;
    stop();
    onLinked();
  };
  const onEvent = () => void check();
  const timer = setInterval(onEvent, LINK_POLL_MS);
  document.addEventListener("visibilitychange", onEvent);
  window.addEventListener("focus", onEvent);
  function stop() {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onEvent);
    window.removeEventListener("focus", onEvent);
  }
  onEvent();
  return stop;
}

/** Next and Done on the guide, and Show me step by step on the video: the screen after this one. */
export function nextPhase(phase: TextsPhase, guide: ShortcutsGuide): TextsPhase {
  const phases = textsPhases(guide);
  return phases[Math.min(phases.indexOf(phase) + 1, phases.length - 1)];
}
