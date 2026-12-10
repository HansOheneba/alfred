import { Link, Text } from "@react-email/components";

import { ALFRED_EMAIL_AVATAR_URL, AlfredEmailFrame, EmailButton, emailColor as color, EmailSection, emailText as text, renderEmail } from "@/lib/email/frame";
import type { BatchEmail } from "@/lib/email/resend";
import type { Update } from "@/lib/whats-new";


export const FOOTNOTE = "You’re getting this because you have an Alfred account.";
export const STOP_LABEL = "Stop these emails";

export const stopLink = (appUrl: string, token: string) => `${appUrl}/email/stop?t=${encodeURIComponent(token)}`;
export const oneClickStop = (appUrl: string, token: string) => `${appUrl}/api/email/stop?t=${encodeURIComponent(token)}`;

const STOP = "https://alfred.invalid/stop";

export function AnnouncementEmail({ title, body, updates, appUrl, stop }: { title: string; body: string; updates?: Update[]; appUrl: string; stop: string }) {
  return (
    <AlfredEmailFrame
      preview={body.slice(0, 120)}
      title={title}
      heading={title}
      footnote={<>{FOOTNOTE} <Link href={stop} style={{ color: color.accent, textDecoration: "underline" }}>{STOP_LABEL}</Link></>}
    >
      <EmailSection>
        {updates?.length ? updates.map((update, index) => (
          <Text key={index} style={text({ fontSize: "16px", lineHeight: "24px", color: color.ink, wordBreak: "break-word" })}>
            <strong>{update.heading}</strong>
            {update.line ? <><br /><span style={{ color: color.muted }}>{update.line}</span></> : null}
          </Text>
        )) : <Text style={text({ fontSize: "16px", lineHeight: "24px", color: color.ink, whiteSpace: "pre-wrap", wordBreak: "break-word" })}>{body}</Text>}
        <EmailButton href={appUrl}>Open Alfred</EmailButton>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export async function announcementEmail({ title, body, updates, appUrl }: { title: string; body: string; updates?: Update[]; appUrl: string }): Promise<(to: string, token: string) => BatchEmail> {
  const html = await renderEmail(<AnnouncementEmail title={title} body={body} updates={updates} appUrl={appUrl} stop={STOP} />);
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

export async function announcementPreview({ title, body, updates }: { title: string; body: string; updates?: Update[] }): Promise<string> {
  const html = await renderEmail(<AnnouncementEmail title={title} body={body} updates={updates} appUrl={PREVIEW_APP_URL} stop="#" />);
  return html.replaceAll(ALFRED_EMAIL_AVATAR_URL, new URL(ALFRED_EMAIL_AVATAR_URL).pathname);
}

const PREVIEW_APP_URL = "https://app.alfred.designtechie.com";
