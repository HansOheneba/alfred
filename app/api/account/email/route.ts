import { createClient } from "@supabase/supabase-js";

import { otpEmail, readResendConfig, sendResendEmail } from "@/lib/email/resend";
import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { notificationJSON, privateJSON, sameOrigin } from "@/lib/notifications/http";
import { DbRateLimiter } from "@/lib/security/db-rate-limit";
import { getAuthUser } from "@/lib/supabase/session";
import { notInvitedResponse } from "@/lib/web/invited";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WINDOW_MS = 15 * 60 * 1000;

/**
 * Sends a 6-digit code to a new email address. The browser then confirms it with
 * `verifyOtp({ type: "email_change" })`, which moves the account to that address.
 */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false, text: "Change your email from the Alfred page." }, 403);
  const user = await getAuthUser();
  if (!user?.email) return privateJSON({ ok: false, text: "Sign in to change your email." }, 401);
  const refused = await notInvitedResponse(user);
  if (refused) return refused;
  let json: unknown;
  try {
    json = await notificationJSON(request);
  } catch {
    return privateJSON({ ok: false, text: "That email could not be read." }, 400);
  }
  const raw = (json as { email?: unknown } | null)?.email;
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!EMAIL.test(email) || email.length > 320) return privateJSON({ ok: false, text: "Enter a valid email address." }, 400);
  if (email === user.email.toLowerCase()) return privateJSON({ ok: false, text: "That’s already your email." }, 400);

  const resend = readResendConfig();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!resend || !url || !serviceRole) return privateJSON({ ok: false, text: "Email codes aren’t set up yet." }, 503);

  try {
    const allowed = await new DbRateLimiter(getDatabaseSettings(), 5, WINDOW_MS).allow(`email-change:${user.id}`, Date.now());
    if (!allowed) return privateJSON({ ok: false, text: "Wait a few minutes before asking for another code." }, 429);
  } catch (error) {
    logError("email_change_rate_limit", error);
    return privateJSON({ ok: false, text: "Couldn’t send a code." }, 500);
  }

  const admin = createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } });
  let code: string | undefined;
  try {
    const { data, error } = await admin.auth.admin.generateLink({ type: "email_change_new", email: user.email, newEmail: email });
    if (error) {
      const taken = /already|registered|exists/i.test(error.message);
      return privateJSON({ ok: false, text: taken ? "Another account uses that email." : "Couldn’t send a code." }, taken ? 409 : 400);
    }
    code = data.properties.email_otp;
  } catch (error) {
    logError("email_change_generate", error);
    return privateJSON({ ok: false, text: "Couldn’t send a code." }, 500);
  }
  if (!code || !/^\d{6,8}$/.test(code)) return privateJSON({ ok: false, text: "Couldn’t send a code." }, 500);

  try {
    const sent = await sendResendEmail(resend, { to: email, ...(await otpEmail(code)) });
    if (!sent.ok) {
      logError("email_change_send", new Error(sent.message));
      return privateJSON({ ok: false, text: "Couldn’t send a code." }, 502);
    }
  } catch (error) {
    logError("email_change_send", error);
    return privateJSON({ ok: false, text: "Couldn’t send a code." }, 502);
  }
  return privateJSON({ ok: true });
}
