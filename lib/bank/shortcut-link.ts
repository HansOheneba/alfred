import { ALFRED_STAGING_PROJECT_REF, type AlfredProjectRef } from "@/lib/config";

/** The name the shortcut imports as, from public/Send to Alfred.shortcut. "Link to my account" runs it by this name. */
export const SHORTCUT_NAME = "Send to Alfred";
/** What the shortcut looks for at the start of its input to know it is being linked, not sent a text. */
export const LINK_MARKER = "alfred-link:";

/** What "Link to my account" hands the shortcut, which saves it to Shortcuts/Alfred/link.json. */
export type ShortcutLink = { key: string; pass?: string };

const KEY = /^alf_[A-Za-z0-9_-]{20,64}$/;
/** The shortcut puts the pass into a web address as it is, so only plain characters may pass. */
const PASS = /^[A-Za-z0-9_-]{8,128}$/;

/** `alfred-link:{"key":"alf_…","pass":"…"}`. The shortcut parses everything after the marker as a dictionary. */
export function linkPayload(link: ShortcutLink): string {
  return `${LINK_MARKER}${JSON.stringify(link.pass ? { key: link.key, pass: link.pass } : { key: link.key })}`;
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
  const { key, pass } = value as Record<string, unknown>;
  if (typeof key !== "string" || !KEY.test(key)) return null;
  return typeof pass === "string" && pass ? { key, pass } : { key };
}

/** Where "Link to my account" goes: runs the shortcut with the link as its text. */
export function shortcutLinkUrl(link: ShortcutLink): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}&input=text&text=${encodeURIComponent(linkPayload(link))}`;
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
