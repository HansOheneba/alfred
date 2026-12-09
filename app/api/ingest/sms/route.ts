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

// Long enough to wait out a held text (see HOLD_MS) and settle it when its other side never comes.
export const maxDuration = 300;

class ForwardedBodyError extends Error {
  constructor(readonly reason: "too_large" | "complex_body" | "unreadable_body" | "bad_request", readonly status: number) {
    super("That request could not be read.");
  }
}

/** The header is only an early rejection hint. Bound the actual bytes before
 * decoding/parsing, and cancel a rejected stream without retaining its content. */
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
      // Positive chunks are bounded by bytes; this also bounds empty chunks.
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

/**
 * Records why a forwarded message was refused, without the message itself:
 * known content type and numeric declared length. Header values and field
 * names may themselves contain private text.
 */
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

/**
 * Receives one payment text from the iPhone Shortcut. Authenticated by the
 * person's own forwarding secret, not a session. The phone has already
 * filtered and cleaned the text; the same check runs again here.
 */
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
      // The shortcut says whose phone it is, so the app can tell them their phone tried with an old key.
      await noteRejected(settings, request.headers.get("x-alfred-account"), "old_key").catch((error) => logError("sms_note_rejected", error));
      return reply({ ok: false, error: "invalid_key", text: "That forwarding key isn't valid. Copy a fresh one from Alfred's Settings." }, 401);
    }
    const { profile } = owner;
    // "Link to my account" saved the key on the phone. ownerForToken has already noted it arrived.
    if (input.kind === "ping" && request.headers.get("x-alfred-link") === "1") {
      // Linking is setting up automated logging, so Alfred says in Chat when it logs each payment.
      after(() => updateNotificationPreferences(settings, profile.profileId, { paymentMentions: true, outgoingMentions: true }).catch((error) => logError("sms_link_mentions", error)));
      return reply({ ok: true, outcome: "linked" });
    }
    // The automation ran and the phone kept the text to itself (a code, or not a payment): it said so with no
    // content. The automation works, so setup and Settings count it as heard, not as an empty run.
    const skipped = request.headers.get("x-alfred-skipped");
    if (input.kind === "ping" && (skipped === "credential" || skipped === "not_payment")) {
      logInfo("sms_skipped_on_phone", { reason: skipped });
      await query(settings, "update public.ingest_tokens set last_text_at = now(), last_text_kept = false where owner_id = $1::uuid", [profile.profileId]);
      after(() => confirmSetupWorking(createSupabaseMessageLog(settings), profile.profileId).catch((error) => logError("sms_setup_working", error)));
      return reply({ ok: true, outcome: "skipped" });
    }
    if (input.kind === "ping") {
      // The automation ran but iOS gave it nothing. Remember when, so Settings can say so.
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
      // Read exactly as live, then keep only a receipt: no message, transaction, notice or model call.
      const receivedAt = input.receivedAt ?? new Date();
      const preview = screened.kind === "payment" ? await previewBankText({ bank: createSupabaseBankStore(settings), now: new Date() }, profile, screened.text, { receivedAt }) : null;
      const receipt = testReceipt(screened, preview, receivedAt, profile.currency);
      await recordTestReceipt(settings, profile.profileId, receipt);
      return reply({ ok: true, outcome: "test", receipt });
    }
    // A real text came through the automation, so it's on: the walkthrough waiting at Done can say so.
    // Setup's last screen and Settings read when a real text last came through, and whether it was kept.
    // One job after the reply, so the text's own delivery keeps its place first.
    const heardFromAutomation = (kept: boolean) => after(() => Promise.all([
      query(settings, "update public.ingest_tokens set last_text_at = now(), last_text_kept = $2 where owner_id = $1::uuid", [profile.profileId, kept]).catch((error) => logError("sms_last_text", error)),
      confirmSetupWorking(createSupabaseMessageLog(settings), profile.profileId).catch((error) => logError("sms_setup_working", error)),
    ]));
    if (screened.kind === "dropped") {
      logRejected(request, screened.reason);
      heardFromAutomation(false);
      return reply({ ok: false, error: "dropped", reason: screened.reason, text: "That isn't a payment text, so Alfred didn't keep it." }, 422);
    }
    const result = await ingestBankMessages(settings, profile, screened.text, { channel: "shortcut", receivedAt: input.receivedAt });
    after(() => deliverBankAutomation(settings, profile, Math.min(startedAt + 55_000, Date.now() + 25_000)));
    heardFromAutomation(true);
    // Texts often arrive in bursts; the summary goes out once they stop.
    if (result.outcomes.length > 0) after(() => announceWhenQuiet(settings, profile).catch((error) => logError("sms_announce", error)));
    // A text that may be one side of a transfer waits for its other side. If none comes, settle it when the wait ends.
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
