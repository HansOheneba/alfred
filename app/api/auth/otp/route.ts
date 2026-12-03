import { createClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { z } from "zod";

import { findInvite, NOT_INVITED } from "@/lib/auth/invites";
import { createEmailOtp } from "@/lib/auth/issue-otp";
import { otpEmail, readResendConfig, sendResendEmail } from "@/lib/email/resend";
import { getDatabaseSettings } from "@/lib/env";
import type { SupabaseSettings } from "@/lib/config";
import { logError } from "@/lib/log";
import { callerBucket, callerNetworkBucket } from "@/lib/security/caller";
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
/** Requests one address can make in 15 minutes, whatever the email. */
const PER_ADDRESS = 10;
/** Requests one IPv6 /64 (or IPv4 address) can make in 15 minutes, so stepping through addresses doesn't help. */
const PER_NETWORK = 30;
/** Requests for one email in 15 minutes. */
const PER_EMAIL = 5;
/** Codes Alfred actually emails in an hour across everyone. Requests that send nothing don't count. */
const SENDS_PER_HOUR = 200;
/**
 * Codes an hour each email can still get from each network once that cap is
 * full, so someone who fills it from their own networks can't stop a person
 * signing in from theirs.
 */
const RESERVED_PER_HOUR = 3;
/** The answer to every code request that gets this far, so it never says whether an email has an account. */
const SENT = { ok: true } as const;

const HAS_ACCOUNT = "select 1 from auth.users where lower(email) = $1 limit 1";

type Mode = "sign-in" | "sign-up";
type Sent = { ok: true } | { ok: false; text: string; status: number };
const FAILED = "Alfred could not send that code.";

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
  const { email, mode } = parsed.data;
  const settings = getDatabaseSettings();

  // Every request counts against the caller and the email, whether or not a code goes out.
  try {
    const now = Date.now();
    const allowed = await new DbRateLimiter(settings, PER_ADDRESS, WINDOW_MS).allow(callerBucket(request, "otp-device"), now)
      && await new DbRateLimiter(settings, PER_NETWORK, WINDOW_MS).allow(callerNetworkBucket(request, "otp-network"), now)
      && await new DbRateLimiter(settings, PER_EMAIL, WINDOW_MS).allow(`otp:${email}`, now);
    if (!allowed) {
      return Response.json({ ok: false, text: "Wait a few minutes before requesting another code." }, { status: 429 });
    }
  } catch (error) {
    logError("otp_rate_limit", error);
    return Response.json({ ok: false, text: FAILED }, { status: 500 });
  }

  if (mode === "sign-up") {
    let invited: boolean;
    try {
      invited = await isInvited(settings, email);
    } catch (error) {
      logError("otp_invite_check", error);
      return Response.json({ ok: false, text: FAILED }, { status: 500 });
    }
    if (!invited) return Response.json({ ok: false, text: NOT_INVITED }, { status: 403 });
  }

  if (!readResendConfig() || !supabaseAdmin()) {
    return Response.json({ ok: false, text: "Email sign-in is not configured." }, { status: 503 });
  }

  // Signing in answers straight away, the same for every email. Whether a code
  // goes out (an account or an invite) is decided afterwards, so neither the
  // answer nor how long it takes says who uses Alfred.
  const reserve = `${callerNetworkBucket(request, "otp-reserve")}:${email}`;
  if (mode === "sign-in") {
    after(async () => {
      try {
        const [known, invited] = await Promise.all([
          query(settings, HAS_ACCOUNT, [email]).then((rows) => rows.length > 0),
          isInvited(settings, email),
        ]);
        if (!known && !invited) return;
        const sent = await sendCode(settings, mode, email, reserve);
        if (!sent.ok) logError("otp_sign_in_send", new Error(sent.text));
      } catch (error) {
        logError("otp_sign_in", error);
      }
    });
    return Response.json(SENT);
  }

  const sent = await sendCode(settings, mode, email, reserve);
  return sent.ok ? Response.json(SENT) : Response.json({ ok: false, text: sent.text }, { status: sent.status });
}

async function isInvited(settings: SupabaseSettings, email: string): Promise<boolean> {
  return Boolean(await findInvite(email, async (value) => (await query(settings, INVITED_FROM_WAITLIST, [value])).length > 0));
}

function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && serviceRole ? createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

/** Makes a code and emails it. Only here does a request count against the hourly cap across everyone. */
async function sendCode(settings: SupabaseSettings, mode: Mode, email: string, reserve: string): Promise<Sent> {
  const resend = readResendConfig();
  const admin = supabaseAdmin();
  if (!resend || !admin) return { ok: false, text: "Email sign-in is not configured.", status: 503 };
  try {
    const now = Date.now();
    const allowed = await new DbRateLimiter(settings, SENDS_PER_HOUR, HOUR_MS).allow("otp-all", now)
      || await new DbRateLimiter(settings, RESERVED_PER_HOUR, HOUR_MS).allow(reserve, now);
    if (!allowed) {
      return { ok: false, text: "Wait a few minutes before requesting another code.", status: 429 };
    }
  } catch (error) {
    logError("otp_rate_limit", error);
    return { ok: false, text: FAILED, status: 500 };
  }
  let issued: Awaited<ReturnType<typeof createEmailOtp>>;
  try {
    issued = await createEmailOtp(mode, email, (params) => admin.auth.admin.generateLink(params));
  } catch (error) {
    logError("otp_generate", error);
    return { ok: false, text: FAILED, status: 500 };
  }
  if (!issued.ok) return { ok: false, text: issued.noAccount ? FAILED : issued.text, status: 400 };
  let message: Awaited<ReturnType<typeof otpEmail>>;
  try {
    message = await otpEmail(issued.code);
  } catch (error) {
    logError("otp_render", error);
    return { ok: false, text: FAILED, status: 500 };
  }
  const sent = await sendResendEmail(resend, { to: email, ...message });
  if (!sent.ok) {
    logError("otp_send", new Error(sent.message));
    return { ok: false, text: FAILED, status: 502 };
  }
  return { ok: true };
}
