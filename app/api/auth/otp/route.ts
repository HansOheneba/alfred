import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { findInvite, NOT_INVITED } from "@/lib/auth/invites";
import { createEmailOtp } from "@/lib/auth/issue-otp";
import { otpEmail, readResendConfig, sendResendEmail } from "@/lib/email/resend";
import { getDatabaseSettings } from "@/lib/env";
import { logError } from "@/lib/log";
import { callerBucket } from "@/lib/security/caller";
import { DbRateLimiter } from "@/lib/security/db-rate-limit";
import { query } from "@/lib/supabase/connection";
import { INVITED_FROM_WAITLIST } from "@/lib/waitlist/invite";

const requestBody = z.object({
  email: z.string().trim().toLowerCase().max(320),
  mode: z.enum(["sign-in", "sign-up"]),
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WINDOW_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** Codes one device can ask for in 15 minutes, whatever the email. */
const PER_DEVICE = 10;
/** Codes Alfred sends in an hour across everyone, so nobody can use it to flood inboxes. */
const PER_HOUR = 200;
/** The answer to every code request that gets this far, so it never says whether an email has an account. */
const SENT = { ok: true } as const;

const HAS_ACCOUNT = "select 1 from auth.users where lower(email) = $1 limit 1";

export async function POST(request: Request): Promise<Response> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ ok: false, text: "That sign-in request could not be read." }, { status: 400 });
  }
  const parsed = requestBody.safeParse(json);
  if (!parsed.success || !EMAIL.test(parsed.data.email)) {
    return Response.json({ ok: false, text: "Enter a valid email address." }, { status: 400 });
  }

  if (parsed.data.mode === "sign-up") {
    let invited: boolean;
    try {
      invited = Boolean(await findInvite(parsed.data.email, async (email) => (await query(getDatabaseSettings(), INVITED_FROM_WAITLIST, [email])).length > 0));
    } catch (error) {
      logError("otp_invite_check", error);
      return Response.json({ ok: false, text: "Alfred could not send that code." }, { status: 500 });
    }
    if (!invited) return Response.json({ ok: false, text: NOT_INVITED }, { status: 403 });
  }

  const resend = readResendConfig();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!resend || !url || !serviceRole) {
    return Response.json({ ok: false, text: "Email sign-in is not configured." }, { status: 503 });
  }

  const settings = getDatabaseSettings();
  try {
    const now = Date.now();
    const allowed = await new DbRateLimiter(settings, PER_DEVICE, WINDOW_MS).allow(callerBucket(request, "otp-device"), now)
      && await new DbRateLimiter(settings, 5, WINDOW_MS).allow(`otp:${parsed.data.email}`, now)
      && await new DbRateLimiter(settings, PER_HOUR, HOUR_MS).allow("otp-all", now);
    if (!allowed) {
      return Response.json({ ok: false, text: "Wait a few minutes before requesting another code." }, { status: 429 });
    }
  } catch (error) {
    logError("otp_rate_limit", error);
    return Response.json({ ok: false, text: "Alfred could not send that code." }, { status: 500 });
  }

  // Signing in with an email that has no account and no invite sends nothing,
  // and answers as if it had, so the form can't be used to find out who uses Alfred.
  if (parsed.data.mode === "sign-in") {
    try {
      const known = (await query(settings, HAS_ACCOUNT, [parsed.data.email])).length > 0;
      if (!known && !(await findInvite(parsed.data.email, async (email) => (await query(settings, INVITED_FROM_WAITLIST, [email])).length > 0))) {
        return Response.json(SENT);
      }
    } catch (error) {
      logError("otp_account_check", error);
      return Response.json({ ok: false, text: "Alfred could not send that code." }, { status: 500 });
    }
  }

  const admin = createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } });
  let issued: Awaited<ReturnType<typeof createEmailOtp>>;
  try {
    issued = await createEmailOtp(parsed.data.mode, parsed.data.email, (params) => admin.auth.admin.generateLink(params));
  } catch (error) {
    logError("otp_generate", error);
    return Response.json({ ok: false, text: "Alfred could not send that code." }, { status: 500 });
  }
  if (!issued.ok && issued.noAccount) return Response.json(SENT);
  if (!issued.ok) return Response.json({ ok: false, text: issued.text }, { status: 400 });

  let message: Awaited<ReturnType<typeof otpEmail>>;
  try {
    message = await otpEmail(issued.code);
  } catch (error) {
    logError("otp_render", error);
    return Response.json({ ok: false, text: "Alfred could not send that code." }, { status: 500 });
  }
  const sent = await sendResendEmail(resend, { to: parsed.data.email, ...message });
  if (!sent.ok) {
    logError("otp_send", new Error(sent.message));
    return Response.json({ ok: false, text: "Alfred could not send that code." }, { status: 502 });
  }

  return Response.json(SENT);
}
