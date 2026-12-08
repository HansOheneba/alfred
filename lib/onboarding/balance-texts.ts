import { SHORTCUT_NAME } from "@/lib/bank/shortcut-name";
import { phoneBrowser, safariMajor, type DeviceHints } from "@/lib/web/home-screen";

/** The file's name is the name the shortcut imports as. */
export const SHORTCUT_FILE = "/Send%20to%20Alfred.shortcut";
/**
 * After Link to my account, Shortcuts opens `back` once the shortcut has finished, so people land on the page
 * they left instead of a fresh one. Not from Alfred on the Home Screen: iOS would open `back` in the browser,
 * so Shortcuts stays put, they switch back to Alfred, and the page moves on by itself.
 */
export function comeBackTo(link: string, back: string, onHomeScreen: boolean): string {
  if (onHomeScreen) return link;
  // Done, cancelled (Switch account? Cancel) or failed: each comes back to the same page.
  const to = encodeURIComponent(back);
  return `${link}&x-success=${to}&x-cancel=${to}&x-error=${to}`;
}

/** "Open Shortcuts" opens the Send to Alfred editor, where the guide adds the Message trigger. */
export const SHORTCUT_EDITOR = `shortcuts://open-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}`;

/** A page with one button that opens the shortcut file, for Alfred on the Home Screen to hand over to Safari. */
export const ADD_SHORTCUT_PAGE = "/add-shortcut";

/**
 * Where "Add the shortcut" goes: the file this build serves, so people always get the shortcut as it is now.
 * (An iCloud link is a copy shared by hand, and went stale when the shortcut changed.) Safari hands a .shortcut
 * file to the Shortcuts app; Chrome and the other iPhone browsers save it to Files, so from those the same file
 * opens in Safari. From the Home Screen, opening the file swaps Alfred for it with no way back, so Safari opens
 * the Add the shortcut page instead and Alfred stays on Step 2. (x-safari- straight to the file only brought
 * Safari forward.)
 */
export function shortcutFileHref(origin: string, hints: DeviceHints): string {
  if (hints.standalone) return `x-safari-${origin}${ADD_SHORTCUT_PAGE}`;
  const browser = phoneBrowser(hints);
  return browser?.startsWith("ios-") && browser !== "ios-safari" ? `x-safari-${origin}${SHORTCUT_FILE}` : SHORTCUT_FILE;
}

/** The oldest iOS whose Message automation can run without asking first. */
export const OLDEST_IOS = 17;

/**
 * An iPhone too old for automated logging. Only a real OS number says so: Safari freezes it at 18_6 from
 * iOS 26, which is never below the oldest.
 */
export function iosTooOld(userAgent: string | null): boolean {
  const os = /\biPhone OS (\d+)_/.exec(userAgent ?? "");
  return os !== null && Number(os[1]) < OLDEST_IOS;
}

/** Balance texts reach Alfred through an iPhone Shortcut, so only an iPhone new enough gets the step, and only while bank texts are on. */
export function showsBalanceTexts(userAgent: string | null, bankTextsOn: boolean): boolean {
  return bankTextsOn && /\biPhone\b/.test(userAgent ?? "") && !iosTooOld(userAgent);
}

/** Where onboarding goes once the answers are saved: balance texts first on an iPhone, then the home screen steps on a phone. */
export function afterSave({ balanceTexts, homeScreen }: { balanceTexts: boolean; homeScreen: boolean }): "texts" | "home" | "first" {
  return balanceTexts ? "texts" : afterTexts({ homeScreen });
}

/** Not now on the intro and Done at the end leave the step the same way. */
export function afterTexts({ homeScreen }: { homeScreen: boolean }): "home" | "first" {
  return homeScreen ? "home" : "first";
}

/**
 * How to turn on the automation, in Shortcuts: a video, or only its still where there is no video yet.
 * Each path has a `{theme}` for the light or dark version.
 */
export type ShortcutsGuide = { poster: string; video: string | null };
export type Theme = "light" | "dark";
export const themed = (path: string, theme: Theme) => path.replace("{theme}", theme);

/** iOS 26 and older start the automation from the Automation tab; iOS 27 has no tab, so it starts from a new shortcut. */
export type GuideVersion = "automation-tab" | "ios27";
/** A guide this iPhone is known to need, or "unsure" when its browser hides the iOS version, so they pick. */
export type GuideFit = GuideVersion | "unsure";
/** Where the pick is kept on this device, so they're asked once. */
export const GUIDE_PICK_KEY = "alfred-shortcuts-guide";
export const SHORTCUTS_GUIDES: Record<GuideVersion, ShortcutsGuide> = {
  "automation-tab": {
    poster: "/guides/automated-logging/automation-tab/turn-on-the-automation-{theme}.jpg",
    video: "/guides/automated-logging/automation-tab/turn-on-the-automation-{theme}.mp4",
  },
  ios27: {
    poster: "/guides/automated-logging/ios27/turn-on-the-automation-{theme}.jpg",
    video: "/guides/automated-logging/ios27/turn-on-the-automation-{theme}.mp4",
  },
};

/** The oldest iOS whose Shortcuts app has no Automation tab. */
const NO_AUTOMATION_TAB = 27;
/** Safari on iOS 26 and later says "iPhone OS 18_6" whatever the real version is. */
const FROZEN_OS: [number, number] = [18, 6];

/**
 * Which guide matches this iPhone. Safari's `Version/NN` is the iOS version, so it decides in Safari.
 * Elsewhere (Chrome, Edge's own stale Version token, Alfred on the Home Screen) the OS number may be the frozen 18_6,
 * which could be iOS 18, 26 or 27: only a number clearly below that is trusted. Anything else is "unsure".
 */
export function shortcutsGuideFor(userAgent: string | null): GuideFit {
  const ua = userAgent ?? "";
  if (phoneBrowser({ userAgent: ua }) === "ios-safari") return safariMajor(ua) >= NO_AUTOMATION_TAB ? "ios27" : "automation-tab";
  const os = /\biPhone OS (\d+)_(\d+)/.exec(ua);
  if (!os) return "unsure";
  const [major, minor] = [Number(os[1]), Number(os[2])];
  const belowFrozen = major < FROZEN_OS[0] || (major === FROZEN_OS[0] && minor < FROZEN_OS[1]);
  return belowFrozen ? "automation-tab" : "unsure";
}

/**
 * The step's screens, in order: the intro, Step 1 add the shortcut, Step 2 link it, Step 3 turn on the automation
 * and its video, then You're all set. `linking` is Step 2 while Alfred waits to hear from the shortcut.
 */
export type TextsPhase = "intro" | "add" | "link" | "linking" | "automation" | "video" | "done";
export type TextsScreen = Exclude<TextsPhase, "linking">;
export const TEXTS_SCREENS: readonly TextsScreen[] = ["intro", "add", "link", "automation", "video", "done"];
export const screenOf = (phase: TextsPhase): TextsScreen => (phase === "linking" ? "link" : phase);

/** Set it up, Add the shortcut and Add it again, Link to my account, Alfred hearing from the shortcut, Show me how, and Done on the video. */
export type TextsEvent = "start" | "add" | "link" | "linked" | "show" | "watched";
const NEXT: Record<TextsPhase, Partial<Record<TextsEvent, TextsPhase>>> = {
  intro: { start: "add" },
  add: { add: "link" },
  link: { add: "link", link: "linking" },
  linking: { add: "link", link: "linking", linked: "automation" },
  automation: { show: "video" },
  video: { watched: "done" },
  done: {},
};

/** Where an event leads; one that doesn't fit the screen changes nothing. */
export function textsStep(phase: TextsPhase, event: TextsEvent): TextsPhase {
  return NEXT[phase][event] ?? phase;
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
