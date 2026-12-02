import { sendResendEmail, type EmailAttachment, type EmailContent, type ResendConfig } from "@/lib/email/resend";
import { renderFeedbackEmail } from "@/lib/email/feedback-template";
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

export async function buildFeedbackEmail(feedback: FeedbackEmail): Promise<EmailContent & { attachments: EmailAttachment[] }> {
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
  const subject = `${kind}: ${preview}`;

  const text = [
    `${kind} from ${who}`,
    "",
    feedback.body,
    "",
    pictures,
    "",
    ...details.map(([label, value]) => `${label}: ${value}`),
  ].join("\n");

  const html = await renderFeedbackEmail({ kind, who, email: feedback.email, body: feedback.body, pictures, details, subject, preview: oneLine.slice(0, 140) });

  return {
    subject,
    text,
    html,
    attachments: feedback.screenshots.map((bytes, index) => ({ filename: `screenshot-${index + 1}.jpg`, content: Buffer.from(bytes).toString("base64") })),
  };
}

/** Sends the email; a failure is reported back, never thrown, because the feedback is already saved. */
export async function emailFeedback(config: ResendConfig, to: string[], feedback: FeedbackEmail, fetchImpl: typeof fetch = fetch) {
  return sendResendEmail(config, { to, replyTo: feedback.email ?? undefined, ...(await buildFeedbackEmail(feedback)) }, fetchImpl);
}
