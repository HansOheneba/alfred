import { APP_URL } from "@/lib/config";
import { sendResendEmail, type EmailContent, type ResendConfig } from "@/lib/email/resend";

/**
 * Letting someone in from the waitlist. The team's waitlist alert carries a
 * link to /invite/<token>; that page asks once more, then marks the email as
 * invited and emails the person a link to create their account.
 */

const TOKEN = /^[0-9a-f]{64}$/;

export const isInviteToken = (value: string) => TOKEN.test(value);

export const inviteLink = (token: string) => `${APP_URL}/invite/${token}`;

export const SIGN_UP_URL = `${APP_URL}/signup`;

export type WaitlistInvite = { email: string; invitedAt: Date | null };

/** The waiting email behind a link, and whether it has been invited. */
export const FIND_BY_TOKEN = "select email, invited_at from public.waitlist where invite_token = $1";

/** Marks the email invited; returns nothing when it already was, so the email goes once. */
export const MARK_INVITED = `update public.waitlist set invited_at = now()
  where invite_token = $1 and invited_at is null
  returning email`;

/** Whether an email was let in from the waitlist. */
export const INVITED_FROM_WAITLIST = "select 1 from public.waitlist where email = $1 and invited_at is not null limit 1";

/** Once an account exists, its waitlist row is no longer needed. */
export const LEAVE_WAITLIST = "delete from public.waitlist where email = $1";

const escape = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

export function buildYoureInEmail(): EmailContent {
  const text = [
    "You’re in",
    "",
    "Your spot in the Alfred beta is ready. Create your account with this email address:",
    SIGN_UP_URL,
    "",
    "Tell Alfred what you spend, in your own words, and Alfred keeps track of it for you.",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f4fa;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif;color:#1d1c27">
<div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e8e4ef;border-radius:20px;padding:32px 24px;text-align:center">
<h1 style="margin:0 0 8px;font-size:24px;line-height:32px">You’re in</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:22px;color:#4a4556">Your spot in the Alfred beta is ready. Create your account with this email address.</p>
<a href="${escape(SIGN_UP_URL)}" style="display:inline-block;background:#6941c6;color:#fff;text-decoration:none;font-size:16px;font-weight:600;line-height:52px;padding:0 28px;border-radius:999px">Open Alfred</a>
<p style="margin:24px 0 0;font-size:13px;line-height:20px;color:#736d7d">Tell Alfred what you spend, in your own words, and Alfred keeps track of it for you.</p>
</div></body></html>`;
  return { subject: "You’re in: your Alfred invite", text, html };
}

/** Sends the invite; a failure is reported back, never thrown, because the invite is already saved. */
export async function emailInvite(config: ResendConfig, to: string, fetchImpl: typeof fetch = fetch) {
  return sendResendEmail(config, { to, ...buildYoureInEmail() }, fetchImpl);
}
