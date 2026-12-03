import { APP_URL } from "@/lib/config";
import { buildInviteMessage, type InviteKind } from "@/lib/email/invite-template";
import { sendResendEmail, type ResendConfig } from "@/lib/email/resend";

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

/** Once an account exists, the waitlist row stays and records when they joined. */
export const MARK_ACCOUNT_CREATED = "update public.waitlist set account_created_at = now() where email = $1 and account_created_at is null";

/** Sends the invite; a failure is reported back, never thrown, because the invite is already saved. */
export async function emailInvite(config: ResendConfig, to: string, fetchImpl: typeof fetch = fetch, appUrl: string = APP_URL, kind: InviteKind = "invite") {
  return sendResendEmail(config, { to, ...(await buildInviteMessage(to, appUrl, kind)) }, fetchImpl);
}
