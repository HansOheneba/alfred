import { Link, Text } from "@react-email/components";

import { SITE_URL } from "@/lib/config";
import { AlfredEmailFrame, EmailAddress, emailColor as color, EmailSection, emailText as text, keepColour, renderEmail, StayWhite } from "@/lib/email/frame";

/** Someone on the waitlist who hasn't been let in yet. */
export type WaitingPerson = { email: string; inviteUrl: string; joinedAt: Date };

export type WaitlistAlert = {
  /** The person who just joined. */
  joined: WaitingPerson;
  /** Everyone still waiting, newest first, the new person included. Null when the list couldn't be read. */
  waiting: WaitingPerson[] | null;
  /** How many are waiting in all; the list may be shorter. */
  total: number | null;
};

const SITE_NAME = SITE_URL.replace("https://", "");

const day = (date: Date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const stamp = (date: Date) => date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
const people = (count: number) => (count === 1 ? "1 person" : `${count} people`);

export const waitlistAlertSubject = (alert: WaitlistAlert) => `Waitlist: ${alert.joined.email} joined`;

export function waitlistAlertPlainText(alert: WaitlistAlert): string {
  const others = (alert.waiting ?? []).filter((person) => person.email !== alert.joined.email);
  return [
    `${alert.joined.email} joined the Alfred waitlist`,
    `Joined: ${stamp(alert.joined.joinedAt)}`,
    `Let them in: ${alert.joined.inviteUrl}`,
    ...(alert.total !== null ? ["", `${people(alert.total)} waiting`] : []),
    ...others.flatMap((person) => ["", `${person.email} (joined ${day(person.joinedAt)})`, `Let them in: ${person.inviteUrl}`]),
    ...(alert.total !== null && alert.waiting && alert.total > alert.waiting.length ? ["", `and ${alert.total - alert.waiting.length} more`] : []),
  ].join("\n");
}

/** A small purple pill, for each row in the list. */
function SmallButton({ href }: { href: string }) {
  return (
    <Link
      href={href}
      style={{
        display: "inline-block",
        backgroundColor: color.accent,
        backgroundImage: keepColour(color.accent),
        color: color.onAccent,
        fontFamily: text({}).fontFamily,
        fontSize: "13px",
        fontWeight: 600,
        lineHeight: "18px",
        padding: "8px 14px",
        borderRadius: "999px",
        textDecoration: "none",
        whiteSpace: "nowrap",
      }}
    >
      <StayWhite>Let them in</StayWhite>
    </Link>
  );
}

function Row({ person, highlight }: { person: WaitingPerson; highlight?: boolean }) {
  return (
    <tr>
      <td style={{ padding: "12px 0", borderTop: `1px solid ${color.line}`, verticalAlign: "middle" }}>
        <Text style={text({ fontSize: "15px", lineHeight: "21px", fontWeight: 600, color: color.ink, wordBreak: "break-all" })}><EmailAddress address={person.email} colour={color.ink} /></Text>
        <Text style={text({ margin: "2px 0 0", fontSize: "13px", lineHeight: "18px", color: highlight ? color.accent : color.muted })}>
          {highlight ? "Just joined" : `Joined ${day(person.joinedAt)}`}
        </Text>
      </td>
      <td align="right" style={{ padding: "12px 0 12px 12px", borderTop: `1px solid ${color.line}`, verticalAlign: "middle", width: "1%" }}>
        <SmallButton href={person.inviteUrl} />
      </td>
    </tr>
  );
}

export function WaitlistAlertEmail({ alert }: { alert: WaitlistAlert }) {
  const list = alert.waiting && alert.waiting.length > 0 ? alert.waiting : [alert.joined];
  const more = alert.total !== null ? alert.total - list.length : 0;
  return (
    <AlfredEmailFrame
      preview={`${alert.joined.email} joined. ${alert.total !== null ? `${people(alert.total)} waiting.` : ""}`.trim()}
      title={waitlistAlertSubject(alert)}
      heading="New on the waitlist"
      subheading={<EmailAddress address={alert.joined.email} colour={color.onAccentSoft} />}
      footnote={
        <>
          Sent to the Alfred team when someone joins the waitlist at{" "}
          <Link href={SITE_URL} style={{ color: color.muted, textDecoration: "underline" }}>{SITE_NAME}</Link>.
        </>
      }
    >
      <EmailSection style={{ paddingBottom: "0" }}>
        <Text style={text({ margin: "0 0 8px", fontSize: "13px", lineHeight: "18px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: color.accent })}>
          {alert.total !== null ? `${people(alert.total)} waiting` : "Waiting"}
        </Text>
        <table width="100%" border={0} cellPadding={0} cellSpacing={0} role="presentation">
          <tbody>
            {list.map((person) => (
              <Row key={person.email} person={person} highlight={person.email === alert.joined.email} />
            ))}
          </tbody>
        </table>
        {more > 0 ? <Text style={text({ margin: "8px 0 0", fontSize: "13px", lineHeight: "18px", color: color.muted })}>and {more} more</Text> : null}
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export async function buildWaitlistAlert(alert: WaitlistAlert): Promise<{ subject: string; text: string; html: string }> {
  return { subject: waitlistAlertSubject(alert), text: waitlistAlertPlainText(alert), html: await renderEmail(<WaitlistAlertEmail alert={alert} />) };
}
