import { Text } from "@react-email/components";

import { APP_URL, SITE_URL } from "@/lib/config";
import { AlfredEmailFrame, EmailAddress, EmailButton, emailColor as color, EmailSection, emailText as text, renderEmail } from "@/lib/email/frame";

/**
 * The invite reads as a short personal note, not a promotion: Gmail files
 * emails with sales-like wording, examples and "beta" talk under Promotions,
 * where people miss that they've been let in.
 */
export const INVITE_EMAIL_SUBJECT = "Your Alfred account is ready";
/** The nudge for someone let in who hasn't signed in yet: no "off the waitlist", just that it's ready. */
export const REMINDER_EMAIL_SUBJECT = "Reminder: your Alfred account is ready";

export type InviteKind = "invite" | "reminder";
const OPENING: Record<InviteKind, string> = { invite: "You’re off the waitlist.", reminder: "Just a reminder that your account is ready." };

/** Where the invite sends people: the app that let them in (staging invites open staging). */
const signUpUrl = (appUrl: string) => `${appUrl}/signup`;
const SITE_NAME = SITE_URL.replace("https://", "");

const MESSAGE_END = "and start telling Alfred what you spend, in your own words.";
const REPLY_LINE = "Questions or ideas? Just reply to this email, it comes straight to us.";
const smallPrint = () => `You’re getting this because you joined the waitlist at ${SITE_NAME}.`;

export function invitePreviewText(kind: InviteKind = "invite"): string {
  return `${kind === "invite" ? "You’re off the waitlist." : "Your account is ready."} Sign in and start telling Alfred what you spend.`;
}

export function invitePlainText(email: string, appUrl: string = APP_URL, kind: InviteKind = "invite"): string {
  return [
    "Hi,",
    "",
    `${OPENING[kind]} Sign in with ${email} ${MESSAGE_END}`,
    "",
    `Open Alfred: ${signUpUrl(appUrl)}`,
    "",
    REPLY_LINE,
    "",
    "Alfred",
    smallPrint(),
  ].join("\n");
}

const note = text({ margin: "0 0 14px", fontSize: "16px", lineHeight: "24px", color: color.ink });

export function InviteEmail({ email, appUrl = APP_URL, kind = "invite" }: { email: string; appUrl?: string; kind?: InviteKind }) {
  return (
    <AlfredEmailFrame preview={invitePreviewText(kind)} title={kind === "invite" ? INVITE_EMAIL_SUBJECT : REMINDER_EMAIL_SUBJECT} heading="Your Alfred account is ready" aboveSignOff={smallPrint()}>
      <EmailSection style={{ paddingTop: "36px" }}>
        <Text style={note}>Hi,</Text>
        <Text style={note}>
          {OPENING[kind]} Sign in with <EmailAddress address={email} colour={color.ink} /> {MESSAGE_END}
        </Text>
        <EmailButton href={signUpUrl(appUrl)}>Open Alfred</EmailButton>
        <Text style={{ ...note, margin: "24px 0 0" }}>{REPLY_LINE}</Text>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export async function buildInviteMessage(email: string, appUrl: string = APP_URL, kind: InviteKind = "invite"): Promise<{ subject: string; text: string; html: string }> {
  return {
    subject: kind === "invite" ? INVITE_EMAIL_SUBJECT : REMINDER_EMAIL_SUBJECT,
    text: invitePlainText(email, appUrl, kind),
    html: await renderEmail(<InviteEmail email={email} appUrl={appUrl} kind={kind} />),
  };
}
