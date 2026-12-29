import { SHORTCUT_NAME } from "@/lib/bank/shortcut-name";
import { phoneBrowser, safariMajor, type DeviceHints } from "@/lib/web/home-screen";
import { after, automationHealth, type AutomationHealth, type HealthSignals } from "@/lib/bank/automation-health";

export function comeBackTo(link: string, back: string, onHomeScreen: boolean): string {
  if (onHomeScreen) return link;
  const to = encodeURIComponent(back);
  return `${link}&x-success=${to}&x-cancel=${to}&x-error=${to}`;
}

export const SHORTCUT_EDITOR = `shortcuts://open-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}`;

export const SHORTCUT_ICLOUD = {
  url: "https://www.icloud.com/shortcuts/8462f6ee482c46e89c753416f01125b9",
  fileSha256: "afb59b95a976d10b9aeedcc0cba850eb4c3c993d5d204f706de863e85332382f",
} as const;

export const OLDEST_IOS = 17;

export function iosTooOld(userAgent: string | null): boolean {
  const os = /\biPhone OS (\d+)_/.exec(userAgent ?? "");
  return os !== null && Number(os[1]) < OLDEST_IOS;
}

export function showsBalanceTexts(userAgent: string | null, bankTextsOn: boolean): boolean {
  return bankTextsOn && /\biPhone\b/.test(userAgent ?? "") && !iosTooOld(userAgent);
}

export function afterSave({ balanceTexts, homeScreen }: { balanceTexts: boolean; homeScreen: boolean }): "texts" | "home" | "first" {
  return balanceTexts ? "texts" : afterTexts({ homeScreen });
}

export function afterTexts({ homeScreen }: { homeScreen: boolean }): "home" | "first" {
  return homeScreen ? "home" : "first";
}

export type ShortcutsGuide = { poster: string; video: string | null };
export type Theme = "light" | "dark";
export const themed = (path: string, theme: Theme) => path.replace("{theme}", theme);

export type GuideVersion = "automation-tab" | "ios27";
export type GuideFit = GuideVersion | "unsure";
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

const NO_AUTOMATION_TAB = 27;
const FROZEN_OS: [number, number] = [18, 6];

export function shortcutsGuideFor(userAgent: string | null): GuideFit {
  const ua = userAgent ?? "";
  if (phoneBrowser({ userAgent: ua }) === "ios-safari") return safariMajor(ua) >= NO_AUTOMATION_TAB ? "ios27" : "automation-tab";
  const os = /\biPhone OS (\d+)_(\d+)/.exec(ua);
  if (!os) return "unsure";
  const [major, minor] = [Number(os[1]), Number(os[2])];
  const belowFrozen = major < FROZEN_OS[0] || (major === FROZEN_OS[0] && minor < FROZEN_OS[1]);
  return belowFrozen ? "automation-tab" : "unsure";
}

export type TextsPhase = "intro" | "copy" | "add" | "link" | "linking" | "automation" | "video" | "check" | "done";
export type TextsScreen = Exclude<TextsPhase, "linking">;
export const TEXTS_SCREENS: readonly TextsScreen[] = ["intro", "copy", "add", "link", "automation", "video", "check", "done"];
export const screenOf = (phase: TextsPhase): TextsScreen => (phase === "linking" ? "link" : phase);

export type TextsEvent = "start" | "copied" | "add" | "again" | "link" | "linked" | "show" | "watched" | "heard";
const NEXT: Record<TextsPhase, Partial<Record<TextsEvent, TextsPhase>>> = {
  intro: { start: "copy" },
  copy: { copied: "add" },
  add: { add: "link" },
  link: { again: "copy", link: "linking" },
  linking: { again: "copy", link: "linking", linked: "automation" },
  automation: { show: "video" },
  video: { watched: "check" },
  check: { heard: "done", again: "copy", show: "video" },
  done: {},
};

export function textsStep(phase: TextsPhase, event: TextsEvent): TextsPhase {
  return NEXT[phase][event] ?? phase;
}

export const LINK_POLL_MS = 2000;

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
