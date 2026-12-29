import { createClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { z } from "zod";

import { findInvite, NOT_INVITED } from "@/lib/auth/invites";
import { createEmailOtp } from "@/lib/auth/issue-otp";
import { leaveSignUpTicket, signUpOpen } from "@/lib/auth/open-sign-up";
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
  mode: z.enum(["sign-in", "sign-up", "reset"]),
  name: z.string().optional(),
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WINDOW_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const PER_ADDRESS = 10;
const PER_NETWORK = 30;
const PER_EMAIL = 5;
const SENDS_PER_HOUR = 200;
const RESERVED_PER_HOUR = 3;
const SENT = { ok: true } as const;

const ACCOUNT = "select email_confirmed_at is not null as confirmed from auth.users where lower(email) = $1 limit 1";

const MAX_NAME = 80;

type Delivery = { mode: "sign-in" | "sign-up"; email: string; name?: string; reserve: string | null; ticket?: boolean };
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
  const name = parsed.data.name?.replace(/\s+/g, " ").trim() || undefined;
  if (name && name.length > MAX_NAME) return Response.json({ ok: false, text: "Use a shorter name." }, { status: 400 });
  const settings = getDatabaseSettings();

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

  let open = false;
  if (mode === "sign-up") {
    let invited: boolean;
    try {
      [invited, open] = await Promise.all([isInvited(settings, email), signUpOpen(settings)]);
    } catch (error) {
      logError("otp_invite_check", error);
      return Response.json({ ok: false, text: FAILED }, { status: 500 });
    }
    if (!invited && !open) return Response.json({ ok: false, text: NOT_INVITED }, { status: 403 });
  }

  if (!readResendConfig() || !supabaseAdmin()) {
    return Response.json({ ok: false, text: "Email sign-in is not configured." }, { status: 503 });
  }

  const reserve = `${callerNetworkBucket(request, "otp-reserve")}:${email}`;
  if (mode !== "sign-up" || open) {
    after(async () => {
      try {
        const [[account], invited] = await Promise.all([
          query<{ confirmed: boolean }>(settings, ACCOUNT, [email]),
          isInvited(settings, email),
        ]);
        if (!account && !open && !(invited && mode !== "reset")) return;
        // Someone who never confirmed their email while sign-up was open waits until it opens again.
        if (account && !account.confirmed && !open && !invited) return;
        const sent = await sendCode(settings, {
          mode: mode === "sign-up" ? "sign-up" : "sign-in",
          email,
          name,
          reserve: account?.confirmed || invited ? reserve : null,
          ticket: !account && !invited,
        });
        if (!sent.ok) logError("otp_sign_in_send", new Error(sent.text));
      } catch (error) {
        logError("otp_sign_in", error);
      }
    });
    return Response.json(SENT);
  }

  const sent = await sendCode(settings, { mode, email, name, reserve });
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

async function sendCode(settings: SupabaseSettings, { mode, email, name, reserve, ticket }: Delivery): Promise<Sent> {
  const resend = readResendConfig();
  const admin = supabaseAdmin();
  if (!resend || !admin) return { ok: false, text: "Email sign-in is not configured.", status: 503 };
  try {
    const now = Date.now();
    const allowed = await new DbRateLimiter(settings, SENDS_PER_HOUR, HOUR_MS).allow("otp-all", now)
      || reserve !== null && await new DbRateLimiter(settings, RESERVED_PER_HOUR, HOUR_MS).allow(reserve, now);
    if (!allowed) {
      return { ok: false, text: "Wait a few minutes before requesting another code.", status: 429 };
    }
  } catch (error) {
    logError("otp_rate_limit", error);
    return { ok: false, text: FAILED, status: 500 };
  }
  let issued: Awaited<ReturnType<typeof createEmailOtp>>;
  try {
    if (ticket) await leaveSignUpTicket(settings, email);
    issued = await createEmailOtp(mode, email, (params) => admin.auth.admin.generateLink(params), name);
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
