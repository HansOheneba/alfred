import { randomUUID } from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { after } from "next/server";

import { readResendConfig } from "@/lib/email/resend";
import { emailFeedback, readFeedbackRecipients } from "@/lib/feedback/email";
import {
  FEEDBACK_BUCKET,
  feedbackParams,
  INSERT_FEEDBACK,
  MAX_FEEDBACK_REQUEST_BYTES,
  readFeedbackForm,
  sendFeedback,
} from "@/lib/feedback/send";
import { logError } from "@/lib/log";
import { privateJSON, sameOrigin } from "@/lib/notifications/http";
import { DbRateLimiter } from "@/lib/security/db-rate-limit";
import { query } from "@/lib/supabase/connection";
import { getAuthUser } from "@/lib/supabase/session";
import { requireOwner } from "@/lib/web/api";

const WINDOW_MS = 60 * 60 * 1000;
const SENDS_PER_WINDOW = 10;
const TRY_AGAIN = "That didn’t go through. Try again.";

/** The private screenshot bucket, through the service role. Null when the keys aren't set. */
function screenshotStore() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRole) return null;
  return createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } }).storage.from(FEEDBACK_BUCKET);
}

/** Saves what a signed-in person saw, with any screenshots, for the team to read. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false, text: "Send feedback from the Alfred app." }, 403);
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const ownerId = owner.profile.profileId;
  const database = owner.settings.supabase;

  if (Number(request.headers.get("content-length") ?? 0) > MAX_FEEDBACK_REQUEST_BYTES) {
    return privateJSON({ ok: false, text: "Those screenshots are too big to send together. Remove one and try again." }, 413);
  }

  try {
    const allowed = await new DbRateLimiter(database, SENDS_PER_WINDOW, WINDOW_MS).allow(`feedback:${ownerId}`, Date.now());
    if (!allowed) return privateJSON({ ok: false, text: "That’s a lot of feedback at once. Try again in an hour." }, 429);
  } catch (error) {
    logError("feedback_rate_limit", error);
    return privateJSON({ ok: false, text: TRY_AGAIN }, 500);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return privateJSON({ ok: false, text: TRY_AGAIN }, 400);
  }
  const input = await readFeedbackForm(form);
  if ("error" in input) return privateJSON({ ok: false, text: input.error }, 400);

  const store = input.screenshots.length ? screenshotStore() : null;
  if (input.screenshots.length && !store) {
    logError("feedback_storage", new Error("Screenshot storage is not configured."));
    return privateJSON({ ok: false, text: TRY_AGAIN }, 503);
  }

  try {
    const userAgent = request.headers.get("user-agent");
    const sent = await sendFeedback(ownerId, input, userAgent, {
      newId: randomUUID,
      upload: async (path, bytes) => {
        const { error } = await store!.upload(path, bytes, { contentType: "image/jpeg", upsert: false });
        if (error) throw error;
      },
      remove: async (paths) => {
        await store!.remove(paths);
      },
      save: async (row) => {
        await query(database, INSERT_FEEDBACK, feedbackParams(row));
      },
    });
    // The team hears about it by email, once the person already sees "Sent".
    const resend = readResendConfig();
    const to = readFeedbackRecipients();
    if (resend && to.length) {
      const email = (await getAuthUser().catch(() => null))?.email ?? null;
      after(async () => {
        const result = await emailFeedback(resend, to, {
          id: sent.id,
          kind: input.kind,
          body: input.body,
          name: owner.profile.preferredName,
          email,
          ownerId,
          userAgent: userAgent ? userAgent.slice(0, 300) : null,
          sentAt: new Date(),
          screenshots: input.screenshots,
        }).catch((error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : "unknown" }));
        if (!result.ok) logError("feedback_email", new Error(result.message));
      });
    }
    return privateJSON({ ok: true, id: sent.id });
  } catch (error) {
    logError("feedback_send", error);
    return privateJSON({ ok: false, text: TRY_AGAIN }, 500);
  }
}
