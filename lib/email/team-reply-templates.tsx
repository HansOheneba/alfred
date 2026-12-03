import { Link, Text } from "@react-email/components";

import { APP_URL, SITE_URL } from "@/lib/config";
import { AlfredEmailFrame, EmailButton, emailColor as color, EmailSection, emailText as text, renderEmail } from "@/lib/email/frame";
import type { EmailContent } from "@/lib/email/resend";

/**
 * What the team sends people from the back office: their report was seen, their
 * report was fixed, or there's no room in the beta for them yet. Copy is from the
 * Figma frames "Email · Feedback seen", "Email · Feedback fixed" and "Email · Waitlist declined".
 */

const SITE_NAME = SITE_URL.replace("https://", "");
const FEEDBACK_FOOTNOTE = "You’re getting this because you sent feedback in Alfred.";
const WAITLIST_FOOTNOTE = `You’re getting this because you joined the waitlist at ${SITE_NAME}.`;

export const SEEN_SUBJECT = "We’ve seen your report";
export const FIXED_SUBJECT = "It’s fixed";
export const DECLINED_SUBJECT = "Your spot on the Alfred waitlist";

const quoted = (body: string) => `“${body.trim()}”`;

function YouToldUs({ body }: { body: string }) {
  return (
    <table width="100%" border={0} cellPadding={0} cellSpacing={0} role="presentation">
      <tbody>
        <tr>
          <td style={{ backgroundColor: color.page, borderRadius: "20px", padding: "20px" }}>
            <Text style={text({ margin: "0 0 8px", fontSize: "13px", lineHeight: "18px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: color.accent, textAlign: "center" })}>
              You told us
            </Text>
            <Text style={text({ fontSize: "15px", lineHeight: "22px", color: color.ink, textAlign: "center", whiteSpace: "pre-wrap", wordBreak: "break-word" })}>{quoted(body)}</Text>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function FeedbackSeenEmail({ body }: { body: string }) {
  return (
    <AlfredEmailFrame preview="Thanks for telling us. We’re on it." title={SEEN_SUBJECT} heading="We’ve seen it" subheading="Thanks for telling us. We’re on it." footnote={FEEDBACK_FOOTNOTE}>
      <EmailSection center>
        <YouToldUs body={body} />
        <Text style={text({ margin: "24px 0 0", fontSize: "16px", lineHeight: "24px", color: color.soft })}>We’ll email you again when it’s fixed.</Text>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export function FeedbackFixedEmail({ body, appUrl = APP_URL }: { body: string; appUrl?: string }) {
  return (
    <AlfredEmailFrame preview="What you told us about is sorted." title={FIXED_SUBJECT} heading="It’s fixed" subheading="What you told us about is sorted." footnote={FEEDBACK_FOOTNOTE}>
      <EmailSection center>
        <YouToldUs body={body} />
        <EmailButton href={appUrl}>Open Alfred</EmailButton>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export function WaitlistDeclinedEmail() {
  return (
    <AlfredEmailFrame
      preview="We can’t let you in just yet. We’ll be in touch."
      title={DECLINED_SUBJECT}
      heading="Hang tight"
      subheading="We can’t let you in just yet."
      footnote={<>You’re getting this because you joined the waitlist at <Link href={SITE_URL} style={{ color: color.muted, textDecoration: "underline" }}>{SITE_NAME}</Link>.</>}
    >
      <EmailSection center>
        <Text style={text({ fontSize: "16px", lineHeight: "24px", color: color.soft })}>The Alfred beta is small for now. We’ll be in touch when there’s room for you.</Text>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export async function feedbackSeenMessage(body: string): Promise<EmailContent> {
  return {
    subject: SEEN_SUBJECT,
    text: ["We’ve seen it", "", "Thanks for telling us. We’re on it.", "", "You told us:", quoted(body), "", "We’ll email you again when it’s fixed.", "", "Alfred", FEEDBACK_FOOTNOTE].join("\n"),
    html: await renderEmail(<FeedbackSeenEmail body={body} />),
  };
}

export async function feedbackFixedMessage(body: string, appUrl: string = APP_URL): Promise<EmailContent> {
  return {
    subject: FIXED_SUBJECT,
    text: ["It’s fixed", "", "What you told us about is sorted.", "", "You told us:", quoted(body), "", `Open Alfred: ${appUrl}`, "", "Alfred", FEEDBACK_FOOTNOTE].join("\n"),
    html: await renderEmail(<FeedbackFixedEmail body={body} appUrl={appUrl} />),
  };
}

export async function waitlistDeclinedMessage(): Promise<EmailContent> {
  return {
    subject: DECLINED_SUBJECT,
    text: ["Hang tight", "", "We can’t let you in just yet.", "", "The Alfred beta is small for now. We’ll be in touch when there’s room for you.", "", "Alfred", WAITLIST_FOOTNOTE].join("\n"),
    html: await renderEmail(<WaitlistDeclinedEmail />),
  };
}
