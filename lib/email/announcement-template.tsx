import { Link, Text } from "@react-email/components";

import { AlfredEmailFrame, EmailButton, emailColor as color, EmailSection, emailText as text, renderEmail } from "@/lib/email/frame";
import type { BatchEmail } from "@/lib/email/resend";

/**
 * A team announcement by email (Figma "Announcement email · Desktop"): the title in the purple
 * band, the message, Open Alfred, and a link to stop these emails that works without signing in.
 */

export const FOOTNOTE = "You’re getting this because you have an Alfred account.";
export const STOP_LABEL = "Stop these emails";

/** The page that turns news emails off; the token is theirs alone. */
export const stopLink = (appUrl: string, token: string) => `${appUrl}/email/stop?t=${encodeURIComponent(token)}`;
/** Mail apps' own unsubscribe button posts here (RFC 8058), no page in between. */
export const oneClickStop = (appUrl: string, token: string) => `${appUrl}/api/email/stop?t=${encodeURIComponent(token)}`;

/** Stands in for each person's stop link while the email is drawn once for everyone. */
const STOP = "https://alfred.invalid/stop";

export function AnnouncementEmail({ title, body, appUrl, stop }: { title: string; body: string; appUrl: string; stop: string }) {
  return (
    <AlfredEmailFrame
      preview={body.slice(0, 120)}
      title={title}
      heading={title}
      footnote={<>{FOOTNOTE} <Link href={stop} style={{ color: color.accent, textDecoration: "underline" }}>{STOP_LABEL}</Link></>}
    >
      <EmailSection>
        <Text style={text({ fontSize: "16px", lineHeight: "24px", color: color.ink, whiteSpace: "pre-wrap", wordBreak: "break-word" })}>{body}</Text>
        <EmailButton href={appUrl}>Open Alfred</EmailButton>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

/** Draws the email once; each person's copy only swaps in their stop link, from their token. */
export async function announcementEmail({ title, body, appUrl }: { title: string; body: string; appUrl: string }): Promise<(to: string, token: string) => BatchEmail> {
  const html = await renderEmail(<AnnouncementEmail title={title} body={body} appUrl={appUrl} stop={STOP} />);
  const subject = title.replace(/[\r\n]+/g, " ");
  return (to, token) => {
    const stop = stopLink(appUrl, token);
    return {
      to,
      subject,
      html: html.replaceAll(STOP, stop),
      text: `${title}\n\n${body}\n\nOpen Alfred: ${appUrl}\n\n${FOOTNOTE} ${STOP_LABEL}: ${stop}`,
      headers: { "List-Unsubscribe": `<${oneClickStop(appUrl, token)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    };
  };
}
