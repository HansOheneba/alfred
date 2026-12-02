import { Link, Text } from "@react-email/components";

import { AlfredEmailFrame, EmailButton, emailColor as color, EmailSection, emailText as text, renderEmail } from "@/lib/email/frame";

/** What the team's feedback email shows: what it's about, who sent it, their words, and the details for tracing it. */
export type FeedbackEmailView = {
  kind: string;
  who: string;
  email: string | null;
  body: string;
  pictures: string;
  details: [string, string][];
  subject: string;
  preview: string;
};

export function FeedbackEmail({ view }: { view: FeedbackEmailView }) {
  return (
    <AlfredEmailFrame
      preview={view.preview}
      title={view.subject}
      heading={view.kind}
      subheading={`From ${view.who}`}
      footnote="Sent to the Alfred team when someone sends feedback from Settings."
    >
      <EmailSection>
        <table width="100%" border={0} cellPadding={0} cellSpacing={0} role="presentation">
          <tbody>
            <tr>
              <td style={{ backgroundColor: color.page, borderRadius: "20px", padding: "20px" }}>
                <Text style={text({ fontSize: "16px", lineHeight: "24px", color: color.ink, whiteSpace: "pre-wrap", wordBreak: "break-word" })}>{view.body}</Text>
              </td>
            </tr>
          </tbody>
        </table>
        <Text style={text({ margin: "12px 0 0", fontSize: "13px", lineHeight: "18px", color: color.muted })}>{view.pictures}</Text>
        {view.email ? (
          <div style={{ textAlign: "center" }}>
            <EmailButton href={`mailto:${view.email}`}>Reply to {view.who}</EmailButton>
          </div>
        ) : null}
      </EmailSection>

      <EmailSection style={{ paddingBottom: "0" }}>
        <Text style={text({ margin: "0 0 8px", fontSize: "13px", lineHeight: "18px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: color.accent })}>
          Details
        </Text>
        <table width="100%" border={0} cellPadding={0} cellSpacing={0} role="presentation">
          <tbody>
            {view.details.map(([label, value]) => (
              <tr key={label}>
                <td style={{ padding: "10px 12px 10px 0", borderTop: `1px solid ${color.line}`, verticalAlign: "top", whiteSpace: "nowrap", width: "1%" }}>
                  <Text style={text({ fontSize: "13px", lineHeight: "18px", color: color.muted })}>{label}</Text>
                </td>
                <td style={{ padding: "10px 0", borderTop: `1px solid ${color.line}`, verticalAlign: "top" }}>
                  {label === "From" && view.email ? (
                    <Text style={text({ fontSize: "13px", lineHeight: "18px", color: color.ink, wordBreak: "break-all" })}>
                      {view.who} (<Link href={`mailto:${view.email}`} style={{ color: color.accent, textDecoration: "none" }}>{view.email}</Link>)
                    </Text>
                  ) : (
                    <Text style={text({ fontSize: "13px", lineHeight: "18px", color: color.ink, wordBreak: "break-all" })}>{value}</Text>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export function renderFeedbackEmail(view: FeedbackEmailView): Promise<string> {
  return renderEmail(<FeedbackEmail view={view} />);
}
