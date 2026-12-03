import { Body, Button, Container, Head, Heading, Html, Img, Link, Preview, Section, Text } from "@react-email/components";
import { render } from "@react-email/render";
import type { CSSProperties, ReactElement, ReactNode } from "react";


/**
 * The shared look of Alfred's emails to people: a white card on lavender, a
 * purple band with Alfred's picture and the heading, then the content, then a
 * small footer saying why they got it. Use it for every new email so they match.
 */

/**
 * 128px transparent crop of public/alfred.png, always from the live app: mail
 * apps fetch it with no sign-in, and staging sits behind Vercel's sign-in wall.
 */
export const ALFRED_EMAIL_AVATAR_URL = "https://app.alfred.designtechie.com/email/alfred.png";

export const emailFont = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** Light-theme tokens from app/theme.css, as hex because email clients ignore CSS variables. */
export const emailColor = {
  page: "#f4f1fb",
  paper: "#ffffff",
  ink: "#1d1c27",
  soft: "#4a4556",
  muted: "#736d7d",
  line: "#ece7f6",
  accent: "#6941c6",
  accentDeep: "#53389e",
  onAccent: "#ffffff",
  onAccentSoft: "#e4dafb",
  codePanel: "#f3effd",
} as const;

/**
 * Gmail's dark mode flips plain colours (purple turns pale) but leaves
 * background images alone, so purple surfaces also carry it as a one-colour gradient.
 */
export const keepColour = (colour: string) => `linear-gradient(${colour}, ${colour})`;

/**
 * Keeps white text white in Gmail's dark mode. Gmail flips the text colour;
 * these two blend layers flip it back. Only Gmail matches the `u + .body` rule.
 * The layers must be exactly the same size: as plain inline spans their edges
 * drifted apart in Gmail on iPhone and showed as white lines above and below
 * the words. An inline-block with a block inside gives both the same box.
 */
export function StayWhite({ children }: { children: ReactNode }) {
  return (
    <span className="gmail-screen" style={{ display: "inline-block", verticalAlign: "top" }}>
      <span className="gmail-difference" style={{ display: "block" }}>
        {children}
      </span>
    </span>
  );
}

/**
 * An email address shown as text. Gmail turns bare addresses into its own blue
 * links (and splits ones with a + in them), so it gets a quiet link of our own.
 */
export function EmailAddress({ address, colour }: { address: string; colour: string }) {
  return (
    <Link href={`mailto:${address}`} style={{ color: colour, textDecoration: "none" }}>
      {address}
    </Link>
  );
}

export const emailText = (style: CSSProperties): CSSProperties => ({ margin: 0, fontFamily: emailFont, ...style });

/** A padded block inside the card. Phones get narrower side padding. */
export function EmailSection({ children, center = false, style }: { children: ReactNode; center?: boolean; style?: CSSProperties }) {
  return (
    <Section className="alfred-inner" style={{ padding: "32px 32px 8px", textAlign: center ? "center" : "left", ...style }}>
      {children}
    </Section>
  );
}

/** The purple pill button. */
export function EmailButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button
      href={href}
      style={{
        display: "inline-block",
        marginTop: "24px",
        backgroundColor: emailColor.accent,
        backgroundImage: keepColour(emailColor.accent),
        color: emailColor.onAccent,
        fontFamily: emailFont,
        fontSize: "16px",
        fontWeight: 600,
        lineHeight: "20px",
        padding: "16px 40px",
        borderRadius: "999px",
        textDecoration: "none",
      }}
    >
      <StayWhite>{children}</StayWhite>
    </Button>
  );
}

export type AlfredEmailFrameProps = {
  /** The line inbox lists show after the subject. */
  preview: string;
  /** The document title; use the subject. */
  title: string;
  /** Big white heading in the purple band. */
  heading: string;
  /** One short line under the heading. */
  subheading?: ReactNode;
  /** Small print at the bottom: why they're getting this email. */
  footnote?: ReactNode;
  /** Small print above Alfred's sign-off, under a thin line. */
  aboveSignOff?: ReactNode;
  children: ReactNode;
};

export function AlfredEmailFrame({ preview, title, heading, subheading, footnote, aboveSignOff, children }: AlfredEmailFrameProps) {
  const color = emailColor;
  return (
    <Html lang="en" dir="ltr">
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <title>{title}</title>
        <style>{`
          u + .body .gmail-screen { background: #000000; mix-blend-mode: screen; }
          u + .body .gmail-difference { background: #000000; mix-blend-mode: difference; }
          @media only screen and (max-width: 480px) {
            .alfred-hero { padding: 40px 20px 36px !important; }
            .alfred-inner { padding-left: 20px !important; padding-right: 20px !important; }
            .alfred-title { font-size: 30px !important; line-height: 36px !important; }
            .alfred-code { font-size: 34px !important; line-height: 40px !important; letter-spacing: 6px !important; }
          }
        `}</style>
      </Head>
      <Body className="body" style={{ margin: 0, padding: "32px 12px", backgroundColor: color.page }}>
        <Preview>{preview}</Preview>
        <Container style={{ maxWidth: "520px", width: "100%", margin: "0 auto" }}>
          <Section style={{ backgroundColor: color.paper, borderRadius: "28px", overflow: "hidden", border: `1px solid ${color.line}` }}>
            {/* The purple band. Solid colour first, for clients that drop gradients. */}
            <Section
              className="alfred-hero"
              bgcolor={color.accent}
              style={{
                backgroundColor: color.accent,
                backgroundImage: `linear-gradient(160deg, ${color.accent} 0%, ${color.accentDeep} 100%)`,
                padding: "48px 32px 44px",
                textAlign: "center",
              }}
            >
              <table align="center" border={0} cellPadding={0} cellSpacing={0} role="presentation">
                <tbody>
                  <tr>
                    <td style={{ backgroundColor: color.paper, borderRadius: "999px", padding: "8px", lineHeight: 0 }}>
                      <Img src={ALFRED_EMAIL_AVATAR_URL} width="72" height="72" alt="Alfred" style={{ display: "block", width: "72px", height: "72px", border: 0 }} />
                    </td>
                  </tr>
                </tbody>
              </table>
              <Heading as="h1" className="alfred-title" style={emailText({ margin: "24px 0 0", fontSize: "34px", lineHeight: "40px", fontWeight: 700, color: color.onAccent })}>
                <StayWhite>{heading}</StayWhite>
              </Heading>
              {subheading ? (
                <Text style={emailText({ margin: "10px 0 0", fontSize: "17px", lineHeight: "25px", color: color.onAccentSoft })}><StayWhite>{subheading}</StayWhite></Text>
              ) : null}
            </Section>

            {children}

            <Section className="alfred-inner" style={{ padding: "28px 32px 32px", textAlign: "center" }}>
              {aboveSignOff ? (
                <>
                  <table width="100%" border={0} cellPadding={0} cellSpacing={0} role="presentation">
                    <tbody>
                      <tr>
                        <td height={1} style={{ height: "1px", fontSize: "0", lineHeight: "0", backgroundColor: color.line }}>
                          &nbsp;
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <Text style={emailText({ margin: "12px 0 12px", fontSize: "13px", lineHeight: "19px", color: color.muted })}>{aboveSignOff}</Text>
                </>
              ) : null}
              <table align="center" border={0} cellPadding={0} cellSpacing={0} role="presentation">
                <tbody>
                  <tr>
                    <td style={{ paddingRight: "8px", verticalAlign: "middle", lineHeight: 0 }}>
                      <Img src={ALFRED_EMAIL_AVATAR_URL} width="24" height="24" alt="" style={{ display: "block", width: "24px", height: "24px", border: 0 }} />
                    </td>
                    <td style={{ verticalAlign: "middle" }}>
                      <Text style={emailText({ fontSize: "14px", lineHeight: "20px", fontWeight: 600, color: color.ink })}>Alfred</Text>
                    </td>
                  </tr>
                </tbody>
              </table>
              {footnote ? <Text style={emailText({ margin: "10px 0 0", fontSize: "12px", lineHeight: "18px", color: color.muted })}>{footnote}</Text> : null}
            </Section>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

/** Renders an email to HTML. React 19 leaves hydration comments in static markup; email clients don't need them. */
export async function renderEmail(email: ReactElement): Promise<string> {
  return (await render(email)).replace(/<!--(?!\[if)[\s\S]*?-->/g, "");
}
