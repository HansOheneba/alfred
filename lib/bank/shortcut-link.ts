import { SHORTCUT_NAME } from "@/lib/bank/shortcut-name";
import { ALFRED_STAGING_PROJECT_REF, type AlfredProjectRef } from "@/lib/config";

export const LINK_MARKER = "alfred-link:";

export type ShortcutLink = { key: string; pass?: string; account: string };

const KEY = /^alf_[A-Za-z0-9_-]{20,64}$/;
const ACCOUNT = /^[0-9a-f]{16}$/;
const PASS = /^[A-Za-z0-9_-]{8,128}$/;

export function linkPayload({ key, pass, account }: ShortcutLink): string {
  return `${LINK_MARKER}${JSON.stringify(pass ? { key, pass, account } : { key, account })}`;
}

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

export const LINK_INPUT = "alfred-link";

export function shortcutLinkUrl(): string {
  return `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}&input=text&text=${LINK_INPUT}`;
}

export function stagingPass(env: Readonly<Record<string, string | undefined>>, projectRef: AlfredProjectRef): string | undefined {
  if (projectRef !== ALFRED_STAGING_PROJECT_REF || env.VERCEL_ENV === "production") return undefined;
  const pass = (env.ALFRED_STAGING_PASS ?? env.VERCEL_AUTOMATION_BYPASS_SECRET)?.trim();
  return pass && PASS.test(pass) ? pass : undefined;
}
