import { phoneBrowser, type DeviceHints } from "@/lib/web/home-screen";

/** The made-up text "Text myself a test" fills in. The person sends it to their own number; no money moves. */
export const SAMPLE_TEXT = "Payment received for GHS 1.00 from Alfred Test. Current Balance: GHS 1.00. Transaction ID: 0000000000";
export const SAMPLE_TEXT_HREF = `sms:&body=${encodeURIComponent(SAMPLE_TEXT)}`;
export const SHORTCUT_FILE = "/send-to-alfred.shortcut";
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

/** The screens of the step, in order. Make it automatic is a video, then six screens with one Shortcuts action each. */
export const TEXTS_PHASES = ["intro", "shortcut", "automation", "guide-1", "guide-2", "guide-3", "guide-4", "guide-5", "guide-6", "waiting", "connected"] as const;
export type TextsPhase = (typeof TEXTS_PHASES)[number];

/** Next and Done on the guide, and Show me step by step on the video: the screen after this one. */
export function nextPhase(phase: TextsPhase): TextsPhase {
  return TEXTS_PHASES[Math.min(TEXTS_PHASES.indexOf(phase) + 1, TEXTS_PHASES.length - 1)];
}

/** The Make it automatic video. Null until the recording is added: the still shows instead. */
export const GUIDE_VIDEO: string | null = null;
/** Pictures of the Shortcuts screens, each in a light and a dark version: `${name}-light.png` and `${name}-dark.png`. */
export const GUIDE_PICTURES = "/guides/automated-logging";

/** One Shortcuts action per screen. The title's odd parts are the words to tap, shown in purple. */
export const GUIDE_STEPS: readonly { title: readonly string[]; picture: string; alt: string; width: number; height: number }[] = [
  { title: ["Tap ", "Automation"], picture: "step-1", width: 350, height: 551, alt: "The Shortcuts app with Automation circled in the bar at the bottom" },
  { title: ["Tap ", "+"], picture: "step-2", width: 350, height: 551, alt: "The Automation screen in Shortcuts with the + button circled at the top right" },
  { title: ["Scroll down and tap ", "Message"], picture: "step-3", width: 350, height: 517, alt: "The New Automation list in Shortcuts with Message circled" },
  { title: ["Tap ", "Message Contains", ", type ", "Balance"], picture: "step-4", width: 350, height: 517, alt: "Message Contains circled first, then Balance typed in the box that opens" },
  { title: ["Pick ", "Run Immediately", ", tap ", "Next"], picture: "step-5", width: 350, height: 517, alt: "Run Immediately ticked first, then Next circled at the top right" },
  { title: ["Tap ", "Send to Alfred"], picture: "step-6", width: 350, height: 551, alt: "The list of your shortcuts with Send to Alfred circled" },
];
