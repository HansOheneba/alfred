import { createClient } from "@supabase/supabase-js";

import { checkCurrentCode, emailChangeNotice, startEmailChange } from "@/lib/accounts/email-change";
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
 * Changing the email takes two codes. With only `email`, a code goes to the
 * current address. With `email` and that `code`, a second code goes to the new
 * address and the current one is told; the browser then confirms the second code
 * with `verifyOtp({ type: "email_change" })`, which moves the account.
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
  const rawCode = (json as { code?: unknown } | null)?.code;
  const currentCode = typeof rawCode === "string" && /^\d{6}$/.test(rawCode.trim()) ? rawCode.trim() : null;
  if (rawCode !== undefined && !currentCode) return privateJSON({ ok: false, text: "That code didn’t work. Check it or send a new one." }, 400);
  if (!EMAIL.test(email) || email.length > 320) return privateJSON({ ok: false, text: "Enter a valid email address." }, 400);
  if (email === user.email.toLowerCase()) return privateJSON({ ok: false, text: "That’s already your email." }, 400);

  const resend = readResendConfig();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!resend || !url || !serviceRole) return privateJSON({ ok: false, text: "Email codes aren’t set up yet." }, 503);

  try {
    const allowed = await new DbRateLimiter(getDatabaseSettings(), 10, WINDOW_MS).allow(`email-change:${user.id}`, Date.now());
    if (!allowed) return privateJSON({ ok: false, text: "Wait a few minutes before asking for another code." }, 429);
  } catch (error) {
    logError("email_change_rate_limit", error);
    return privateJSON({ ok: false, text: "Couldn’t send a code." }, 500);
  }

  const settings = getDatabaseSettings();
  if (!currentCode) {
    try {
      const code = await startEmailChange(settings, user.id, email);
      const sent = await sendResendEmail(resend, { to: user.email, ...(await otpEmail(code)) });
      if (!sent.ok) {
        logError("email_change_current_send", new Error(sent.message));
        return privateJSON({ ok: false, text: "Couldn’t send a code." }, 502);
      }
    } catch (error) {
      logError("email_change_current", error);
      return privateJSON({ ok: false, text: "Couldn’t send a code." }, 500);
    }
    return privateJSON({ ok: true, step: "current" });
  }

  try {
    const checked = await checkCurrentCode(settings, user.id, email, currentCode);
    if (checked === "wrong") return privateJSON({ ok: false, text: "That code didn’t work. Check it or send a new one." }, 400);
    if (checked === "expired") return privateJSON({ ok: false, text: "That code has run out. Send a new one." }, 400);
  } catch (error) {
    logError("email_change_current_check", error);
    return privateJSON({ ok: false, text: "Couldn’t check that code." }, 500);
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
  // The current address hears about it, so a change they didn't ask for doesn't go unnoticed.
  await sendResendEmail(resend, { to: user.email, ...emailChangeNotice(email) })
    .then((sent) => { if (!sent.ok) logError("email_change_notice", new Error(sent.message)); })
    .catch((error: unknown) => logError("email_change_notice", error));
  return privateJSON({ ok: true, step: "new" });
}
