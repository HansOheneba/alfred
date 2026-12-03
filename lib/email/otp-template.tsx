import { Text } from "@react-email/components";

import { EMAIL_OTP_EXPIRY_SECONDS, formatEmailOtpExpiry } from "@/lib/auth/email-otp";
import { AlfredEmailFrame, ALFRED_EMAIL_AVATAR_URL, emailColor as color, EmailSection, emailText as text, keepColour, renderEmail, StayWhite } from "@/lib/email/frame";

export { ALFRED_EMAIL_AVATAR_URL };

export const OTP_EMAIL_SUBJECT = "Your Alfred sign-in code";

/** The code leads the subject, so it shows in the notification and phones offer to fill it in. */
export const otpSubject = (code: string) => `${code} is your Alfred sign-in code`;

/** "1 hour" reads as "the next hour"; "10 minutes" as "the next 10 minutes". */
export function otpExpiryLine(expiryLabel: string): string {
  return `Works for the next ${expiryLabel.replace(/^1 /, "")}.`;
}

export const OTP_SMALL_PRINT = "Didn’t ask for this? You can ignore this email.";

export function otpPreviewText(expiryLabel: string): string {
  return `Enter it in Alfred to sign in. ${otpExpiryLine(expiryLabel)}`;
}

export function otpPlainText(code: string, expiryLabel: string): string {
  return ["Your sign-in code", "", code, "", otpExpiryLine(expiryLabel), "", OTP_SMALL_PRINT, "", "Alfred"].join("\n");
}

/**
 * The code is one unbroken run of digits, not a box per digit, so a tap or
 * double-click selects all of it and Gmail and Apple Mail recognise it and
 * offer their own Copy code. Emails can't run a copy button of their own.
 * White on purple, like the heading: Gmail's dark mode turned purple digits on
 * a pale panel into pale on pale.
 */
function CodePanel({ code }: { code: string }) {
  return (
    <table width="100%" border={0} cellPadding={0} cellSpacing={0} role="presentation">
      <tbody>
        <tr>
          <td
            align="center"
            className="alfred-code-panel"
            style={{ backgroundColor: color.accent, backgroundImage: keepColour(color.accent), borderRadius: "20px", padding: "26px 12px" }}
          >
            <Text
              className="alfred-code"
              style={text({ fontSize: "42px", lineHeight: "50px", fontWeight: 700, letterSpacing: "10px", color: color.onAccent, whiteSpace: "nowrap" })}
            >
              <StayWhite>{code}</StayWhite>
            </Text>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function OtpEmail({ code, expiryLabel }: { code: string; expiryLabel: string }) {
  return (
    <AlfredEmailFrame preview={otpPreviewText(expiryLabel)} title={OTP_EMAIL_SUBJECT} heading="Your sign-in code" aboveSignOff={OTP_SMALL_PRINT}>
      <EmailSection center style={{ paddingTop: "36px" }}>
        <CodePanel code={code} />
        <Text style={text({ margin: "14px 0 0", fontSize: "15px", lineHeight: "22px", color: color.muted })}>{otpExpiryLine(expiryLabel)}</Text>
      </EmailSection>
    </AlfredEmailFrame>
  );
}

export async function buildOtpMessage(code: string): Promise<{ subject: string; text: string; html: string }> {
  const safeCode = code.replace(/[^\d]/g, "");
  const expiryLabel = formatEmailOtpExpiry(EMAIL_OTP_EXPIRY_SECONDS);
  return {
    subject: otpSubject(safeCode),
    text: otpPlainText(safeCode, expiryLabel),
    html: await renderEmail(<OtpEmail code={safeCode} expiryLabel={expiryLabel} />),
  };
}
