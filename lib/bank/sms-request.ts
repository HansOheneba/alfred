import type { DropReason } from "@/lib/bank/sms-filter";
import type { SmsTestReceipt } from "@/lib/bank/sms-test-mode";

export type SmsForwardRequest = {
  text: string;
  receivedAt?: string;
  test?: boolean;
};

export type SmsForward =
  | { kind: "ping" }
  | { kind: "text"; text: string; receivedAt: Date | undefined; test: boolean };

export type SmsIngestResponse =
  | { ok: true; outcome: "logged"; found: number; duplicates: number; needsLabel: number }
  | { ok: true; outcome: "linked" }
  | { ok: true; outcome: "skipped" }
  | { ok: true; outcome: "test"; receipt: SmsTestReceipt }
  | { ok: false; error: "dropped"; reason: DropReason; text: string }
  | { ok: false; error: "empty" | "bad_request" | "missing_key" | "invalid_key" | "too_large" | "rate_limited" | "needs_ai" | "failed"; text: string };

export const MAX_TEXT = 4000;
const KEYS = new Set(["text", "receivedAt", "test"]);

export class SmsRequestError extends Error {
  constructor() {
    super("Send JSON with a text field.");
  }
}

function receivedAt(value: string, now: number): Date | undefined {
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= now + 5 * 60_000 && time >= now - 45 * 86_400_000 ? new Date(time) : undefined;
}

export function readSmsForward(raw: string, now: number): SmsForward {
  if (!raw.trim()) return { kind: "ping" };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new SmsRequestError();
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new SmsRequestError();
  const record = body as Record<string, unknown>;
  if (Object.keys(record).some((key) => !KEYS.has(key))) throw new SmsRequestError();
  const { text, receivedAt: at, test } = record;
  if (typeof text !== "string" || text.length > MAX_TEXT) throw new SmsRequestError();
  if (at !== undefined && typeof at !== "string") throw new SmsRequestError();
  if (test !== undefined && typeof test !== "boolean") throw new SmsRequestError();
  if (!text.trim()) return { kind: "ping" };
  return { kind: "text", text: text.trim(), receivedAt: at ? receivedAt(at, now) : undefined, test: test === true };
}
