import { sendResendEmail, type EmailContent, type ResendConfig } from "@/lib/email/resend";

/**
 * The email someone gets right after joining the waitlist, so they know it
 * worked and what happens next. The invite itself comes later ("You’re in").
 */

export function buildOnTheListEmail(): EmailContent {
  const text = [
    "You’re on the list",
    "",
    "Thanks for joining the Alfred beta waitlist. We’re letting people in a few at a time, and we’ll email you here when your spot is ready.",
    "",
    "Alfred keeps track of your money when you tell it what you spend, in your own words.",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f4fa;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif;color:#1d1c27">
<div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e8e4ef;border-radius:20px;padding:32px 24px;text-align:center">
<h1 style="margin:0 0 8px;font-size:24px;line-height:32px">You’re on the list</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:22px;color:#4a4556">Thanks for joining the Alfred beta waitlist. We’re letting people in a few at a time, and we’ll email you here when your spot is ready.</p>
<p style="margin:0;font-size:13px;line-height:20px;color:#736d7d">Alfred keeps track of your money when you tell it what you spend, in your own words.</p>
</div></body></html>`;
  return { subject: "You’re on the Alfred waitlist", text, html };
}

/** Sends the confirmation; a failure is reported back, never thrown, because the email is already saved. */
export async function emailOnTheList(config: ResendConfig, to: string, fetchImpl: typeof fetch = fetch) {
  return sendResendEmail(config, { to, ...buildOnTheListEmail() }, fetchImpl);
}
