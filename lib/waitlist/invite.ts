import { APP_URL } from "@/lib/config";
import { buildInviteMessage, type InviteKind } from "@/lib/email/invite-template";
import { sendResendEmail, type ResendConfig } from "@/lib/email/resend";


const TOKEN = /^[0-9a-f]{64}$/;

export const isInviteToken = (value: string) => TOKEN.test(value);

export const inviteLink = (token: string) => `${APP_URL}/invite/${token}`;

export const SIGN_UP_URL = `${APP_URL}/signup`;

export type WaitlistInvite = { email: string; invitedAt: Date | null };

export const FIND_BY_TOKEN = "select email, invited_at from public.waitlist where invite_token = $1";

export const MARK_INVITED = `update public.waitlist set invited_at = now()
  where invite_token = $1 and invited_at is null
  returning email`;

export const INVITED_FROM_WAITLIST = "select 1 from public.waitlist where email = $1 and invited_at is not null limit 1";

export const MARK_ACCOUNT_CREATED = "update public.waitlist set account_created_at = now() where email = $1 and account_created_at is null";

export async function emailInvite(config: ResendConfig, to: string, fetchImpl: typeof fetch = fetch, appUrl: string = APP_URL, kind: InviteKind = "invite") {
  return sendResendEmail(config, { to, ...(await buildInviteMessage(to, appUrl, kind)) }, fetchImpl);
}
