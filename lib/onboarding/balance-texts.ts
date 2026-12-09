import { SHORTCUT_NAME } from "@/lib/bank/shortcut-name";
import { phoneBrowser, safariMajor, type DeviceHints } from "@/lib/web/home-screen";
import { after, automationHealth, type AutomationHealth, type HealthSignals } from "@/lib/bank/automation-health";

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

/**
 * Where "Add the shortcut" goes: Send to Alfred shared from iCloud, which opens Shortcuts' Add Shortcut sheet
 * from Safari, other browsers and Alfred on the Home Screen alike. (A .shortcut file served from here doesn't:
 * Safari downloads it, and the Home Screen app swaps Alfred for it with no way back.) The link is a copy of
 * public/Send to Alfred.shortcut, so it records that file's SHA-256, and a test fails when the file changes
 * until someone adds the new file in Shortcuts, copies its iCloud link and puts both here.
 */
export const SHORTCUT_ICLOUD = {
  url: "https://www.icloud.com/shortcuts/491b19ff577f408899f981214132d12e",
  fileSha256: "92a182cd3d99a3487a34535b8bede7bdf06a27984563017eadc997c7b9cb5da7",
} as const;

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
 * The step's screens, in order: the intro, Step 1 copy the key, Step 2 add the shortcut, Step 3 link it, Step 4
 * turn on the automation and its video, the check that a real text comes through, then You're all set. `linking`
 * is Step 3 while Alfred waits to hear from the shortcut.
 */
export type TextsPhase = "intro" | "copy" | "add" | "link" | "linking" | "automation" | "video" | "check" | "done";
export type TextsScreen = Exclude<TextsPhase, "linking">;
export const TEXTS_SCREENS: readonly TextsScreen[] = ["intro", "copy", "add", "link", "automation", "video", "check", "done"];
export const screenOf = (phase: TextsPhase): TextsScreen => (phase === "linking" ? "link" : phase);

/**
 * Set it up, Copy my key, Add the shortcut, Add it again (back to copying a new key), Link to my account, Alfred
 * hearing from the shortcut, Show me how, Done on the video, and a real text coming through the automation.
 */
export type TextsEvent = "start" | "copied" | "add" | "again" | "link" | "linked" | "show" | "watched" | "heard";
const NEXT: Record<TextsPhase, Partial<Record<TextsEvent, TextsPhase>>> = {
  intro: { start: "copy" },
  copy: { copied: "add" },
  add: { add: "link" },
  link: { again: "copy", link: "linking" },
  linking: { again: "copy", link: "linking", linked: "automation" },
  automation: { show: "video" },
  video: { watched: "check" },
  // An old key here means adding the shortcut again; watching the video again is Back to it.
  check: { heard: "done", again: "copy", show: "video" },
  done: {},
};

/** Where an event leads; one that doesn't fit the screen changes nothing. */
export function textsStep(phase: TextsPhase, event: TextsEvent): TextsPhase {
  return NEXT[phase][event] ?? phase;
}

export const LINK_POLL_MS = 2000;

/** What Alfred last heard from the phone: linked, or turned away (an old key) at a time. */
type LinkState = { linked: boolean; rejectedAt: string | null };

async function linkState(): Promise<LinkState> {
  try {
    const response = await fetch("/api/bank/token", { cache: "no-store" });
    const result = (await response.json()) as { ok?: boolean; linked?: boolean; rejected?: { at?: unknown } | null };
    const at = typeof result.rejected?.at === "string" ? result.rejected.at : null;
    return { linked: result.ok === true && result.linked === true, rejectedAt: result.ok === true ? at : null };
  } catch {
    return { linked: false, rejectedAt: null };
  }
}

/**
 * Asks Alfred whether the shortcut has linked: now, every LINK_POLL_MS while the page shows, and whenever
 * the person comes back to it from Shortcuts. Calls onLinked once, then stops. Calls onRejected once when the
 * phone tried after `since` with a key Alfred turned away (an old shortcut, or one added before the last key
 * was copied), and carries on, since adding it again links it. Returns stop.
 */
export function watchLinked(onLinked: () => void, onRejected: () => void = () => {}, since: number = Date.now()): () => void {
  let stopped = false;
  let checking = false;
  let toldRejected = false;
  const check = async () => {
    if (stopped || checking || document.visibilityState === "hidden") return;
    checking = true;
    const state = await linkState();
    checking = false;
    if (stopped) return;
    if (state.linked) {
      stop();
      onLinked();
      return;
    }
    if (!toldRejected && state.rejectedAt && Date.parse(state.rejectedAt) >= since) {
      toldRejected = true;
      onRejected();
    }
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

export const CHECK_POLL_MS = 3000;

/**
 * What the automation has done since `since`: anything from before setup's last step (an empty run or a text
 * from an earlier setup) doesn't count, so the check only says Got it for a text that came through now.
 */
export function healthSince(signals: HealthSignals, since: number): AutomationHealth {
  return automationHealth({
    ...signals,
    lastEmptyAt: after(signals.lastEmptyAt, since) ? signals.lastEmptyAt : null,
    lastRejectedAt: after(signals.lastRejectedAt, since) ? signals.lastRejectedAt : null,
    lastTextAt: after(signals.lastTextAt, since) ? signals.lastTextAt : null,
  });
}

async function readSignals(): Promise<HealthSignals | null> {
  try {
    const response = await fetch("/api/bank/token", { cache: "no-store" });
    const result = (await response.json()) as { ok?: boolean; signals?: HealthSignals };
    return result.ok === true && result.signals ? result.signals : null;
  } catch {
    return null;
  }
}

/**
 * Setup's last check: asks Alfred how the automation is doing every CHECK_POLL_MS while the page shows, and when
 * the person comes back from making a payment. Calls onHealth with each change; stops by itself once it's working.
 */
export function watchHealth(onHealth: (health: AutomationHealth) => void, since: number): () => void {
  let stopped = false;
  let checking = false;
  let last: AutomationHealth | null = null;
  const check = async () => {
    if (stopped || checking || document.visibilityState === "hidden") return;
    checking = true;
    const signals = await readSignals();
    checking = false;
    if (stopped || !signals) return;
    const health = healthSince(signals, since);
    if (health !== last) {
      last = health;
      onHealth(health);
    }
    if (health === "working") stop();
  };
  const onEvent = () => void check();
  const timer = setInterval(onEvent, CHECK_POLL_MS);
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
