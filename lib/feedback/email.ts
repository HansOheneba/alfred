import { sendResendEmail, type EmailAttachment, type EmailContent, type ResendConfig } from "@/lib/email/resend";
import type { FeedbackKind } from "@/lib/feedback/send";

/**
 * Each piece of feedback is also emailed to the team, with its screenshots
 * attached, so nobody has to go looking in the database. The addresses come
 * from FEEDBACK_EMAIL_TO (one, or several split by commas); with none set,
 * feedback is only saved.
 */

const ADDRESS = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;

const KIND_LABELS: Record<FeedbackKind, string> = {
  broke: "Something broke",
  confusing: "Confusing",
  idea: "An idea",
};

export type FeedbackEmail = {
  id: string;
  kind: FeedbackKind | null;
  body: string;
  name: string;
  email: string | null;
  ownerId: string;
  userAgent: string | null;
  sentAt: Date;
  screenshots: Uint8Array[];
};

export function readFeedbackRecipients(value = process.env.FEEDBACK_EMAIL_TO): string[] {
  return (value ?? "").split(",").map((item) => item.trim().toLowerCase()).filter((item) => ADDRESS.test(item)).slice(0, 5);
}

const escape = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

export function buildFeedbackEmail(feedback: FeedbackEmail): EmailContent & { attachments: EmailAttachment[] } {
  const kind = feedback.kind ? KIND_LABELS[feedback.kind] : "Feedback";
  const who = feedback.name.trim() || feedback.email || "Someone";
  const oneLine = feedback.body.replace(/\s+/g, " ");
  const preview = oneLine.length > 60 ? `${oneLine.slice(0, 59).trimEnd()}…` : oneLine;
  const when = feedback.sentAt.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const count = feedback.screenshots.length;
  const pictures = count === 0 ? "No screenshots" : count === 1 ? "1 screenshot attached" : `${count} screenshots attached`;
  const details: [string, string][] = [
    ["From", feedback.email ? `${who} (${feedback.email})` : who],
    ["Sent", when],
    ["Device", feedback.userAgent ?? "Unknown"],
    ["Account", feedback.ownerId],
    ["Feedback id", feedback.id],
  ];

  const text = [
    `${kind} from ${who}`,
    "",
    feedback.body,
    "",
    pictures,
    "",
    ...details.map(([label, value]) => `${label}: ${value}`),
  ].join("\n");

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f4fa;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif;color:#1d1c27">
<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e8e4ef;border-radius:20px;padding:24px">
<p style="margin:0 0 4px;font-size:12px;font-weight:600;color:#6941c6">${escape(kind)}</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:28px">From ${escape(who)}</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:22px;white-space:pre-wrap">${escape(feedback.body)}</p>
<p style="margin:0 0 16px;font-size:13px;color:#736d7d">${escape(pictures)}</p>
<table style="font-size:12px;line-height:18px;color:#736d7d;border-collapse:collapse">${details
    .map(([label, value]) => `<tr><td style="padding:2px 12px 2px 0;vertical-align:top;white-space:nowrap">${escape(label)}</td><td style="padding:2px 0;word-break:break-all">${escape(value)}</td></tr>`)
    .join("")}</table>
</div></body></html>`;

  return {
    subject: `${kind}: ${preview}`,
    text,
    html,
    attachments: feedback.screenshots.map((bytes, index) => ({ filename: `screenshot-${index + 1}.jpg`, content: Buffer.from(bytes).toString("base64") })),
  };
}

/** Sends the email; a failure is reported back, never thrown, because the feedback is already saved. */
export async function emailFeedback(config: ResendConfig, to: string[], feedback: FeedbackEmail, fetchImpl: typeof fetch = fetch) {
  return sendResendEmail(config, { to, replyTo: feedback.email ?? undefined, ...buildFeedbackEmail(feedback) }, fetchImpl);
}
