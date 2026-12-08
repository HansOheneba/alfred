import { createHash } from "node:crypto";

import { SHORTCUT_NAME } from "@/lib/bank/shortcut-name";
import { ALFRED_STAGING_PROJECT_REF, type AlfredProjectRef } from "@/lib/config";

/** What the shortcut looks for at the start of its input to know it is being linked, not sent a text. */
export const LINK_MARKER = "alfred-link:";

/**
 * What Add the shortcut copies, for the shortcut's one import question ("Paste what Alfred copied").
 * The shortcut keeps it inside itself, never in a file: iPhones with iCloud Drive off have no Shortcuts folder.
 */
export type ShortcutLink = { key: string; pass?: string; account: string };

const KEY = /^alf_[A-Za-z0-9_-]{20,64}$/;
const ACCOUNT = /^[0-9a-f]{16}$/;
/** The shortcut puts the pass into a web address as it is, so only plain characters may pass. */
const PASS = /^[A-Za-z0-9_-]{8,128}$/;

/**
 * Who a link is for, without saying who: the same for every link one person makes, different between people.
 * It sits in a web address and on the phone, so it is a hash, never the id or email.
 */
export function shortcutAccount(ownerId: string): string {
  return createHash("sha256").update(`alfred-shortcut-account:${ownerId}`).digest("hex").slice(0, 16);
}

/** `alfred-link:{"key":"alf_…","pass":"…","account":"…"}`. The shortcut parses everything after the marker as a dictionary. */
export function linkPayload({ key, pass, account }: ShortcutLink): string {
  return `${LINK_MARKER}${JSON.stringify(pass ? { key, pass, account } : { key, account })}`;
}

/** The shortcut's own reading of its input: a link, or null for anything else (a bank text). */
export function readLinkPayload(input: string): ShortcutLink | null {
  if (!input.startsWith(LINK_MARKER)) return null;
  let value: unknown;
  try {
    value = JSON.parse(input.slice(LINK_MARKER.length));
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const { key, pass, account } = value as Record<string, unknown>;
  if (typeof key !== "string" || !KEY.test(key) || typeof account !== "string" || !ACCOUNT.test(account)) return null;
  return typeof pass === "string" && pass ? { key, pass, account } : { key, account };
}

/** What "Link to my account" runs the shortcut with: it sends the key it was given on import back to Alfred. */
export const LINK_INPUT = "alfred-link";

/**
 * Where "Link to my account" goes: runs the shortcut once. The x-callback form lets the page add where
 * Shortcuts comes back to once the shortcut is done (comeBackTo in lib/onboarding/balance-texts).
 */
export function shortcutLinkUrl(): string {
  return `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}&input=text&text=${LINK_INPUT}`;
}

/**
 * Vercel's Protection Bypass for Automation secret, which lets the phone past staging's sign-in.
 * Only on staging's database and never on a production deploy, so a live link never carries it.
 */
export function stagingPass(env: Readonly<Record<string, string | undefined>>, projectRef: AlfredProjectRef): string | undefined {
  if (projectRef !== ALFRED_STAGING_PROJECT_REF || env.VERCEL_ENV === "production") return undefined;
  const pass = (env.ALFRED_STAGING_PASS ?? env.VERCEL_AUTOMATION_BYPASS_SECRET)?.trim();
  return pass && PASS.test(pass) ? pass : undefined;
}
