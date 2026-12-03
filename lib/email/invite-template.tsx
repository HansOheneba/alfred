import { Link, Text } from "@react-email/components";
import type { ReactNode } from "react";

import { APP_URL, SITE_URL } from "@/lib/config";
import { AlfredEmailFrame, EmailAddress, EmailButton, keepColour, StayWhite, emailColor as color, EmailSection, emailText as text, renderEmail } from "@/lib/email/frame";

export const INVITE_EMAIL_SUBJECT = "You’re in: your Alfred invite";

/** Where the invite sends people: the app that let them in (staging invites open staging). */
const signUpUrl = (appUrl: string) => `${appUrl}/signup`;
const SITE_NAME = SITE_URL.replace("https://", "");

/** What people can say, and what Alfred says back. */
const EXAMPLES: [string, string][] = [
  ["Spent 40 on lunch", "Saved. 40 on lunch, under Food."],
  ["Budget 300 for food this month", "Done. 300 for Food this month."],
  ["How much have I spent this week?", "185 so far this week. Most of it on Food."],
];

export function invitePreviewText(): string {
  return "Your spot in the Alfred beta is ready. Open Alfred to create your account.";
}

export function invitePlainText(email: string, appUrl: string = APP_URL): string {
  return [
    "You’re in",
    "",
    "Your spot in the Alfred beta is ready.",
    `Create your account with ${email}:`,
    signUpUrl(appUrl),
    "",
    "Then just tell Alfred, in your own words:",
    ...EXAMPLES.map(([said]) => `  “${said}”`),
    "",
    "Alfred",
    `You’re getting this because you joined the waitlist at ${SITE_NAME}.`,
  ].join("\n");
}

function Bubble({ mine, children }: { mine: boolean; children: ReactNode }) {
  return (
    <table width="100%" border={0} cellPadding={0} cellSpacing={0} role="presentation">
      <tbody>
        <tr>
          <td align={mine ? "right" : "left"} style={{ padding: "0 0 8px" }}>
            <table border={0} cellPadding={0} cellSpacing={0} role="presentation" style={{ maxWidth: "82%" }}>
              <tbody>
                <tr>
                  <td
                    style={{
                      backgroundColor: mine ? color.accent : color.paper,
                      backgroundImage: mine ? keepColour(color.accent) : undefined,
                      borderRadius: mine ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                      padding: "10px 14px",
                    }}
                  >
                    <Text style={text({ fontSize: "15px", lineHeight: "21px", color: mine ? color.onAccent : color.ink })}>{mine ? <StayWhite>{children}</StayWhite> : children}</Text>
                  </td>
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function InviteEmail({ email, appUrl = APP_URL }: { email: string; appUrl?: string }) {
  return (
    <AlfredEmailFrame
      preview={invitePreviewText()}
      title={INVITE_EMAIL_SUBJECT}
      heading="You’re in"
      subheading="Your spot in the Alfred beta is ready."
      footnote={
        <>
          You’re getting this because you joined the waitlist at{" "}
          <Link href={SITE_URL} style={{ color: color.muted, textDecoration: "underline" }}>{SITE_NAME}</Link>.
        </>
      }
    >
      <EmailSection center>
        <Text style={text({ fontSize: "16px", lineHeight: "24px", color: color.soft })}>Create your account with</Text>
        <Text style={text({ margin: "2px 0 0", fontSize: "16px", lineHeight: "24px", fontWeight: 600, color: color.ink, wordBreak: "break-all" })}><EmailAddress address={email} colour={color.ink} /></Text>
        <EmailButton href={signUpUrl(appUrl)}>Open Alfred</EmailButton>
      </EmailSection>

      <EmailSection>
        <table width="100%" border={0} cellPadding={0} cellSpacing={0} role="presentation">
          <tbody>
            <tr>
              <td style={{ backgroundColor: color.page, borderRadius: "20px", padding: "20px 16px 12px" }}>
                <Text style={text({ margin: "0 0 14px", fontSize: "13px", lineHeight: "18px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: color.accent, textAlign: "center" })}>
                  Just tell Alfred
                </Text>
                {EXAMPLES.map(([said, reply]) => (
                  <div key={said}>
                    <Bubble mine>{said}</Bubble>
                    <Bubble mine={false}>{reply}</Bubble>
                  </div>
                ))}
              </td>
            </tr>
          </tbody>
        </table>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export async function buildInviteMessage(email: string, appUrl: string = APP_URL): Promise<{ subject: string; text: string; html: string }> {
  return { subject: INVITE_EMAIL_SUBJECT, text: invitePlainText(email, appUrl), html: await renderEmail(<InviteEmail email={email} appUrl={appUrl} />) };
}
