import { inviteLink } from "@/lib/waitlist/invite";
import { sendResendEmail, type EmailContent, type ResendConfig } from "@/lib/email/resend";

/**
 * When someone new joins the waitlist, the team gets an email, sent to the
 * same addresses as feedback (FEEDBACK_EMAIL_TO). Replying goes to the person.
 */

export type WaitlistJoin = { email: string; token: string; joinedAt: Date; waiting: number | null };

const escape = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

export function buildWaitlistEmail(join: WaitlistJoin): EmailContent {
  const when = join.joinedAt.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const waiting = join.waiting === null ? null : join.waiting === 1 ? "1 person on the waitlist" : `${join.waiting} people on the waitlist`;
  const lines = [`${join.email} joined the Alfred waitlist`, "", `Joined: ${when}`, ...(waiting ? [waiting] : []), "", `Let them in: ${inviteLink(join.token)}`];
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f4fa;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif;color:#1d1c27">
<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e8e4ef;border-radius:20px;padding:24px">
<p style="margin:0 0 4px;font-size:12px;font-weight:600;color:#6941c6">Waitlist</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;word-break:break-all">${escape(join.email)}</h1>
<p style="margin:0 0 4px;font-size:13px;color:#736d7d">Joined ${escape(when)}</p>
${waiting ? `<p style="margin:0 0 16px;font-size:13px;color:#736d7d">${escape(waiting)}</p>` : ""}
<a href="${escape(inviteLink(join.token))}" style="display:inline-block;margin-top:16px;background:#6941c6;color:#fff;text-decoration:none;font-size:15px;font-weight:600;line-height:44px;padding:0 24px;border-radius:999px">Let them in</a>
</div></body></html>`;
  return { subject: `Waitlist: ${join.email} joined`, text: lines.join("\n"), html };
}

/** Sends the alert; a failure is reported back, never thrown, because the email is already saved. */
export async function emailWaitlistJoin(config: ResendConfig, to: string[], join: WaitlistJoin, fetchImpl: typeof fetch = fetch) {
  return sendResendEmail(config, { to, replyTo: join.email, ...buildWaitlistEmail(join) }, fetchImpl);
}

export const COUNT_WAITLIST = "select count(*)::int as count from public.waitlist";
