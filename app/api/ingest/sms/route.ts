import { after } from "next/server";

import { announceWhenQuiet, ingestBankMessages, ownerForToken, releaseHeldTexts } from "@/lib/bank/service";
import { HOLD_MS } from "@/lib/bank/holds";
import { noteRejected } from "@/lib/bank/ingest-keys";
import { deliverBankAutomation } from "@/lib/bank/automation";
import { LIMITS } from "@/lib/config";
import { getDatabaseSettings } from "@/lib/env";
import { logError, logInfo } from "@/lib/log";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { confirmSetupWorking } from "@/lib/onboarding/chat-setup";
import { DbRateLimiter } from "@/lib/security/db-rate-limit";
import { query } from "@/lib/supabase/connection";
import { updateNotificationPreferences } from "@/lib/notifications/store";
import { bankTextsOff, bankTextsOn } from "@/lib/bank/switch";
import { screenSmsText } from "@/lib/bank/sms-filter";
import { previewBankText } from "@/lib/bank/ingest";
import { createSupabaseBankStore } from "@/lib/bank/store";
import { recordTestReceipt, testReceipt } from "@/lib/bank/sms-test-mode";
import { readSmsForward, SmsRequestError, type SmsForward, type SmsIngestResponse } from "@/lib/bank/sms-request";

export const maxDuration = 300;

class ForwardedBodyError extends Error {
  constructor(readonly reason: "too_large" | "complex_body" | "unreadable_body" | "bad_request", readonly status: number) {
    super("That request could not be read.");
  }
}

async function readBoundedText(request: Request): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const pieces: string[] = [];
  let bytes = 0;
  let chunks = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      chunks += 1;
      if (bytes > LIMITS.maxBodyBytes) throw new ForwardedBodyError("too_large", 413);
      if (chunks > LIMITS.maxBodyBytes + 1) throw new ForwardedBodyError("complex_body", 400);
      pieces.push(decoder.decode(value, { stream: true }));
    }
    pieces.push(decoder.decode());
    return pieces.join("");
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error instanceof ForwardedBodyError ? error : new ForwardedBodyError("unreadable_body", 400);
  } finally {
    reader.releaseLock();
  }
}

function logRejected(request: Request, reason: string, extra: Record<string, string | number | boolean> = {}): void {
  logInfo("sms_ingest_rejected", {
    reason,
    contentType: /^(?:application\/(?:json|x-www-form-urlencoded)|text\/plain)(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? "") ? request.headers.get("content-type")! : "other",
    declaredLength: /^\d{1,10}$/.test(request.headers.get("content-length") ?? "") ? request.headers.get("content-length")! : "",
    ...extra,
  });
}

function reply(body: SmsIngestResponse, status = 200): Response {
  return Response.json(body, { status });
}

export async function POST(request: Request): Promise<Response> {
  if (!bankTextsOn()) return bankTextsOff();
  const startedAt = Date.now();
  const header = request.headers.get("authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim() || request.headers.get("x-alfred-key")?.trim() || "";
  if (!token) {
    logRejected(request, "missing_key");
    return reply({ ok: false, error: "missing_key", text: "Missing forwarding key." }, 401);
  }

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > LIMITS.maxBodyBytes) {
    await request.body?.cancel().catch(() => {});
    logRejected(request, "too_large");
    return reply({ ok: false, error: "too_large", text: "That message is too long." }, 413);
  }

  let raw: string;
  let input: SmsForward;
  try {
    raw = await readBoundedText(request);
    input = readSmsForward(raw, Date.now());
  } catch (error) {
    const failure = error instanceof ForwardedBodyError ? error : new ForwardedBodyError("bad_request", 400);
    logRejected(request, failure.reason);
    return reply({ ok: false, error: failure.status === 413 ? "too_large" : "bad_request", text: error instanceof SmsRequestError ? error.message : failure.message }, failure.status);
  }

  try {
    const settings = getDatabaseSettings();
    const owner = await ownerForToken(settings, token);
    if (!owner) {
      logRejected(request, "invalid_key");
      await noteRejected(settings, request.headers.get("x-alfred-account"), "old_key").catch((error) => logError("sms_note_rejected", error));
      return reply({ ok: false, error: "invalid_key", text: "That forwarding key isn't valid. Copy a fresh one from Alfred's Settings." }, 401);
    }
    const { profile } = owner;
    if (input.kind === "ping" && request.headers.get("x-alfred-link") === "1") {
      after(() => updateNotificationPreferences(settings, profile.profileId, { paymentMentions: true, outgoingMentions: true }).catch((error) => logError("sms_link_mentions", error)));
      return reply({ ok: true, outcome: "linked" });
    }
    const skipped = request.headers.get("x-alfred-skipped");
    if (input.kind === "ping" && (skipped === "credential" || skipped === "not_payment")) {
      logInfo("sms_skipped_on_phone", { reason: skipped });
      await query(settings, "update public.ingest_tokens set last_text_at = now(), last_text_kept = false where owner_id = $1::uuid", [profile.profileId]);
      after(() => confirmSetupWorking(createSupabaseMessageLog(settings), profile.profileId).catch((error) => logError("sms_setup_working", error)));
      return reply({ ok: true, outcome: "skipped" });
    }
    if (input.kind === "ping") {
      logRejected(request, "no_text", { bodyBytes: new TextEncoder().encode(raw).length, blankBody: raw.trim().length === 0 });
      await query(settings, "update public.ingest_tokens set last_empty_at = now() where owner_id = $1::uuid", [profile.profileId]);
      return reply({ ok: false, error: "empty", text: "The message arrived empty." }, 400);
    }
    const limiter = new DbRateLimiter(settings, 60, 60_000);
    if (!(await limiter.allow(`ingest:${profile.profileId}`, Date.now()))) {
      return reply({ ok: false, error: "rate_limited", text: "Too many messages at once." }, 429);
    }
    const screened = screenSmsText(input.text);
    if (input.test || owner.testMode) {
      const receivedAt = input.receivedAt ?? new Date();
      const preview = screened.kind === "payment" ? await previewBankText({ bank: createSupabaseBankStore(settings), now: new Date() }, profile, screened.text, { receivedAt }) : null;
      const receipt = testReceipt(screened, preview, receivedAt, profile.currency);
      await recordTestReceipt(settings, profile.profileId, receipt);
      return reply({ ok: true, outcome: "test", receipt });
    }
    const heardFromAutomation = (kept: boolean) => after(() => Promise.all([
      query(settings, "update public.ingest_tokens set last_text_at = now(), last_text_kept = $2 where owner_id = $1::uuid", [profile.profileId, kept]).catch((error) => logError("sms_last_text", error)),
      confirmSetupWorking(createSupabaseMessageLog(settings), profile.profileId).catch((error) => logError("sms_setup_working", error)),
    ]));
    if (screened.kind === "dropped") {
      logRejected(request, screened.reason);
      heardFromAutomation(false);
      return reply({ ok: false, error: "dropped", reason: screened.reason, text: "That isn't a payment text, so Alfred didn't keep it." }, 422);
    }
    const result = await ingestBankMessages(settings, profile, screened.text, { channel: "shortcut", receivedAt: input.receivedAt, withoutAI: request.headers.get("x-alfred-ai") === "no" });
    if (result.needsAI) {
      logRejected(request, "needs_ai");
      heardFromAutomation(false);
      return reply({ ok: false, error: "needs_ai", text: "Alfred needs AI to read that text." }, 422);
    }
    after(() => deliverBankAutomation(settings, profile, Math.min(startedAt + 55_000, Date.now() + 25_000)));
    heardFromAutomation(true);
    if (result.outcomes.length > 0) after(() => announceWhenQuiet(settings, profile).catch((error) => logError("sms_announce", error)));
    const held = result.outcomes.map((item) => Date.parse(item.message.heldUntil ?? "")).filter(Number.isFinite);
    if (held.length) after(async () => {
      await new Promise((resolve) => setTimeout(resolve, Math.min(Math.max(...held) - Date.now() + 2_000, HOLD_MS + 5_000)));
      const released = await releaseHeldTexts(settings, profile).catch((error) => { logError("sms_release_held", error); return 0; });
      if (released) await deliverBankAutomation(settings, profile, Date.now() + 25_000);
    });
    return reply({
      ok: true,
      outcome: "logged",
      found: result.found,
      duplicates: result.duplicates,
      needsLabel: result.outcomes.filter((item) => item.outcome === "needs_label" && !item.message.heldUntil).length,
    });
  } catch (error) {
    logError("sms_ingest", error);
    return reply({ ok: false, error: "failed", text: "Alfred couldn't read that message." }, 500);
  }
}
