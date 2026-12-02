import { Link, Text } from "@react-email/components";

import { SITE_URL } from "@/lib/config";
import { AlfredEmailFrame, EmailAddress, EmailButton, emailColor as color, EmailSection, emailText as text, renderEmail } from "@/lib/email/frame";
import { sendResendEmail, type EmailContent, type ResendConfig } from "@/lib/email/resend";

/**
 * The email someone gets right after joining the waitlist, so they know it
 * worked and what happens next. The invite itself comes later ("You’re in").
 */

export const ON_THE_LIST_SUBJECT = "You’re on the Alfred waitlist";

const SITE_NAME = SITE_URL.replace("https://", "");

export function onTheListPlainText(email: string): string {
  return [
    "You’re on the list",
    "",
    "Thanks for joining the Alfred beta.",
    "We’re letting people in a few at a time.",
    `We’ll email you at ${email} when your spot is ready.`,
    "",
    `See what Alfred does: ${SITE_URL}`,
    "",
    "Alfred",
    `You’re getting this because you joined the waitlist at ${SITE_NAME}.`,
  ].join("\n");
}

export function OnTheListEmail({ email }: { email: string }) {
  return (
    <AlfredEmailFrame
      preview="Thanks for joining. We’ll email you when your spot is ready."
      title={ON_THE_LIST_SUBJECT}
      heading="You’re on the list"
      subheading="Thanks for joining the Alfred beta."
      footnote={
        <>
          You’re getting this because you joined the waitlist at{" "}
          <Link href={SITE_URL} style={{ color: color.muted, textDecoration: "underline" }}>{SITE_NAME}</Link>.
        </>
      }
    >
      <EmailSection center>
        <Text style={text({ fontSize: "16px", lineHeight: "24px", color: color.soft })}>
          We’re letting people in a few at a time. We’ll email you at
        </Text>
        <Text style={text({ margin: "2px 0 0", fontSize: "16px", lineHeight: "24px", fontWeight: 600, color: color.ink, wordBreak: "break-all" })}><EmailAddress address={email} colour={color.ink} /></Text>
        <Text style={text({ margin: "2px 0 0", fontSize: "16px", lineHeight: "24px", color: color.soft })}>when your spot is ready.</Text>
        <EmailButton href={SITE_URL}>See what Alfred does</EmailButton>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export async function buildOnTheListEmail(email: string): Promise<EmailContent> {
  return { subject: ON_THE_LIST_SUBJECT, text: onTheListPlainText(email), html: await renderEmail(<OnTheListEmail email={email} />) };
}

/** Sends the confirmation; a failure is reported back, never thrown, because the email is already saved. */
export async function emailOnTheList(config: ResendConfig, to: string, fetchImpl: typeof fetch = fetch) {
  return sendResendEmail(config, { to, ...(await buildOnTheListEmail(to)) }, fetchImpl);
}
