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
/** Someone the team invited from the back office's Settings: they never joined the waitlist. */
export const TEAM_INVITE_EMAIL_SUBJECT = "You’re invited to try Alfred";

export type InviteKind = "invite" | "reminder" | "team";

const SITE_NAME = SITE_URL.replace("https://", "");
const WAITLIST_SMALL_PRINT = `You’re getting this because you joined the waitlist at ${SITE_NAME}.`;
const MESSAGE_END = "and start telling Alfred what you spend, in your own words.";

type InviteCopy = {
  subject: string;
  heading: string;
  subheading?: string;
  preview: string;
  greeting: boolean;
  /** The sentence around the email address: before it, and after it. */
  message: [string, string];
  smallPrint: string;
};

const COPY: Record<InviteKind, InviteCopy> = {
  invite: {
    subject: INVITE_EMAIL_SUBJECT,
    heading: "Your Alfred account is ready",
    preview: "You’re off the waitlist. Sign in and start telling Alfred what you spend.",
    greeting: true,
    message: ["You’re off the waitlist. Sign in with", MESSAGE_END],
    smallPrint: WAITLIST_SMALL_PRINT,
  },
  reminder: {
    subject: REMINDER_EMAIL_SUBJECT,
    heading: "Your Alfred account is ready",
    preview: "Your account is ready. Sign in and start telling Alfred what you spend.",
    greeting: true,
    message: ["Just a reminder that your account is ready. Sign in with", MESSAGE_END],
    smallPrint: WAITLIST_SMALL_PRINT,
  },
  team: {
    subject: TEAM_INVITE_EMAIL_SUBJECT,
    heading: TEAM_INVITE_EMAIL_SUBJECT,
    subheading: "Two weeks of telling Alfred what you spend.",
    preview: "Two weeks of telling Alfred what you spend.",
    greeting: false,
    message: ["We’d like you to try Alfred over the next two weeks. Sign in with", "and tell Alfred what you spend, in your own words."],
    smallPrint: "You’re getting this because the Alfred team invited you.",
  },
};

/** Where the invite sends people: the app that let them in (staging invites open staging). */
const signUpUrl = (appUrl: string) => `${appUrl}/signup`;
const REPLY_LINE = "Questions or ideas? Just reply to this email, it comes straight to us.";

export const invitePreviewText = (kind: InviteKind = "invite") => COPY[kind].preview;

export function invitePlainText(email: string, appUrl: string = APP_URL, kind: InviteKind = "invite"): string {
  const copy = COPY[kind];
  return [
    ...(copy.greeting ? ["Hi,", ""] : []),
    `${copy.message[0]} ${email} ${copy.message[1]}`,
    "",
    `Open Alfred: ${signUpUrl(appUrl)}`,
    "",
    REPLY_LINE,
    "",
    "Alfred",
    copy.smallPrint,
  ].join("\n");
}

const note = text({ margin: "0 0 14px", fontSize: "16px", lineHeight: "24px", color: color.ink });

export function InviteEmail({ email, appUrl = APP_URL, kind = "invite" }: { email: string; appUrl?: string; kind?: InviteKind }) {
  const copy = COPY[kind];
  return (
    <AlfredEmailFrame preview={copy.preview} title={copy.subject} heading={copy.heading} subheading={copy.subheading} aboveSignOff={copy.smallPrint}>
      <EmailSection style={{ paddingTop: "36px" }}>
        {copy.greeting && <Text style={note}>Hi,</Text>}
        <Text style={note}>
          {copy.message[0]} <EmailAddress address={email} colour={color.ink} /> {copy.message[1]}
        </Text>
        <EmailButton href={signUpUrl(appUrl)}>Open Alfred</EmailButton>
        <Text style={{ ...note, margin: "24px 0 0" }}>{REPLY_LINE}</Text>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export async function buildInviteMessage(email: string, appUrl: string = APP_URL, kind: InviteKind = "invite"): Promise<{ subject: string; text: string; html: string }> {
  return {
    subject: COPY[kind].subject,
    text: invitePlainText(email, appUrl, kind),
    html: await renderEmail(<InviteEmail email={email} appUrl={appUrl} kind={kind} />),
  };
}
