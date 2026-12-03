import { checkPasswordCode, savePassword, signedInRecently, startPasswordCode } from "@/lib/accounts/password-change";
import { otpEmail, readResendConfig, sendResendEmail } from "@/lib/email/resend";
import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { notificationJSON, privateJSON, sameOrigin } from "@/lib/notifications/http";
import { DbRateLimiter } from "@/lib/security/db-rate-limit";
import { getAuthUser } from "@/lib/supabase/session";
import { notInvitedResponse } from "@/lib/web/invited";

const WINDOW_MS = 15 * 60 * 1000;
const WRONG_CODE = "That code didn’t work. Check it or send a new one.";

/**
 * Sets the signed-in person's password. Signed in within the last 10 minutes,
 * `password` alone saves it. Otherwise a code goes to their inbox first
 * (answer `step: "code"`), and `password` with that `code` saves it.
 */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return privateJSON({ ok: false, text: "Set your password from the Alfred page." }, 403);
  const user = await getAuthUser();
  if (!user?.email) return privateJSON({ ok: false, text: "Sign in to set a password." }, 401);
  const refused = await notInvitedResponse(user);
  if (refused) return refused;
  let json: unknown;
  try {
    json = await notificationJSON(request);
  } catch {
    return privateJSON({ ok: false, text: "That password could not be read." }, 400);
  }
  const body = json as { password?: unknown; code?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password : "";
  if (password.length < 8) return privateJSON({ ok: false, text: "Use at least 8 characters" }, 400);
  if (Buffer.byteLength(password, "utf8") > 72) return privateJSON({ ok: false, text: "Use at most 72 characters" }, 400);
  const code = typeof body?.code === "string" && /^\d{6}$/.test(body.code.trim()) ? body.code.trim() : null;
  if (body?.code !== undefined && !code) return privateJSON({ ok: false, text: WRONG_CODE }, 400);

  const settings = getDatabaseSettings();
  const recent = signedInRecently(user.signedInAt);

  // Only code emails and code checks count, so an old session left open
  // somewhere can't use up the limit of someone who has just signed in.
  if (code || !recent) {
    try {
      if (!(await new DbRateLimiter(settings, 10, WINDOW_MS).allow(`password:${user.id}`, Date.now()))) {
        return privateJSON({ ok: false, text: "Wait a few minutes, then try again." }, 429);
      }
    } catch (error) {
      logError("password_rate_limit", error);
      return privateJSON({ ok: false, text: "Couldn’t save" }, 500);
    }
  }

  if (code) {
    try {
      const checked = await checkPasswordCode(settings, user.id, code);
      if (checked === "wrong") return privateJSON({ ok: false, text: WRONG_CODE }, 400);
      if (checked === "expired") return privateJSON({ ok: false, text: "That code has run out. Send a new one." }, 400);
    } catch (error) {
      logError("password_code_check", error);
      return privateJSON({ ok: false, text: "Couldn’t check that code." }, 500);
    }
  } else if (!recent) {
    const resend = readResendConfig();
    if (!resend) return privateJSON({ ok: false, text: "Email codes aren’t set up yet." }, 503);
    try {
      const fresh = await startPasswordCode(settings, user.id);
      const sent = await sendResendEmail(resend, { to: user.email, ...(await otpEmail(fresh)) });
      if (!sent.ok) {
        logError("password_code_send", new Error(sent.message));
        return privateJSON({ ok: false, text: "Couldn’t send a code." }, 502);
      }
    } catch (error) {
      logError("password_code", error);
      return privateJSON({ ok: false, text: "Couldn’t send a code." }, 500);
    }
    return privateJSON({ ok: true, step: "code" });
  }

  try {
    if (!(await savePassword(settings, user.id, password))) return privateJSON({ ok: false, text: "Couldn’t save" }, 500);
  } catch (error) {
    logError("password_save", error);
    return privateJSON({ ok: false, text: "Couldn’t save" }, 500);
  }
  return privateJSON({ ok: true, step: "saved" });
}
