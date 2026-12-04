import { describe, expect, it, vi } from "vitest";

import type { GenerateLinkParams, GenerateLinkResponse } from "@supabase/auth-js";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AuthForm } from "@/app/auth-form";
import { CodeBoxes } from "@/app/settings/settings-screen";
import { EMAIL_OTP_EXPIRY_SECONDS, EMAIL_OTP_LENGTH, emailOtpDigits, formatEmailOtpExpiry, isEmailOtp } from "@/lib/auth/email-otp";
import { createEmailOtp, publicOtpError } from "@/lib/auth/issue-otp";
import { ALFRED_EMAIL_AVATAR_URL, otpExpiryLine } from "@/lib/email/otp-template";
import { formatFromAddress, otpEmail, sendResendEmail } from "@/lib/email/resend";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));

const SIGN_IN_CODE = "6543210987".slice(0, EMAIL_OTP_LENGTH);
const FALLBACK_CODE = "1112223334".slice(0, EMAIL_OTP_LENGTH);

describe("email code length", () => {
  it("is one Supabase allows", () => {
    expect(Number.isInteger(EMAIL_OTP_LENGTH)).toBe(true);
    expect(EMAIL_OTP_LENGTH).toBeGreaterThanOrEqual(6);
    expect(EMAIL_OTP_LENGTH).toBeLessThanOrEqual(10);
  });

  it("keeps only digits, at most one code long", () => {
    expect(emailOtpDigits("12 34-56ab78 90 12")).toBe("123456789012".slice(0, EMAIL_OTP_LENGTH));
    expect(emailOtpDigits("abc")).toBe("");
  });

  it("accepts a whole code and nothing shorter, longer or not digits", () => {
    const whole = "1234567890".slice(0, EMAIL_OTP_LENGTH);
    expect(isEmailOtp(whole)).toBe(true);
    expect(isEmailOtp(whole.slice(1))).toBe(false);
    expect(isEmailOtp(`${whole}1`)).toBe(false);
    expect(isEmailOtp(`${whole.slice(1)}x`)).toBe(false);
  });

  it("refuses to send a code that isn't that long, so a changed Supabase setting can't slip past the screen", async () => {
    for (const code of ["1234", "1234567890123".slice(0, EMAIL_OTP_LENGTH + 1), "123456789".slice(0, EMAIL_OTP_LENGTH - 1)]) {
      const issued = await createEmailOtp("sign-in", "person@example.com", async () => link(code, "magiclink"));
      expect(issued).toEqual({ ok: false, text: "Alfred could not send that code." });
    }
  });

  it("shows one box per digit on the sign-in screen", () => {
    const markup = renderToStaticMarkup(createElement(AuthForm, { mode: "sign-in", preview: { screen: "verify", email: "person@example.com", code: "12" } }));
    const digits = markup.match(/<div class="auth-digits"[^>]*>(.*?)<\/div>/)?.[1] ?? "";
    expect(digits.match(/<span/g)).toHaveLength(EMAIL_OTP_LENGTH);
    expect(markup).toContain(`pattern="[0-9]{${EMAIL_OTP_LENGTH}}"`);
  });

  it("shows one box per digit when changing email or password in Settings", () => {
    const markup = renderToStaticMarkup(createElement(CodeBoxes, { value: "12", onChange: () => {}, labelledBy: "label" }));
    expect(markup.match(/<span/g)).toHaveLength(EMAIL_OTP_LENGTH);
    expect(markup).toContain(`maxLength="${EMAIL_OTP_LENGTH}"`);
  });
});

describe("otp email", () => {
  it("formats a bare address with the Alfred name", () => {
    expect(formatFromAddress(" alfred@example.com ")).toBe("Alfred <alfred@example.com>");
    expect(formatFromAddress("Alfred <alfred@example.com>")).toBe("Alfred <alfred@example.com>");
    expect(formatFromAddress("not an email")).toBeNull();
  });

  it("puts only the numeric code in the message", async () => {
    const message = await otpEmail("12<3456>");
    expect(message.subject).toBe("123456 is your Alfred sign-in code");
    expect(message.text).toContain("123456");
    expect(message.text).not.toContain("12<3456>");
    expect(message.html).toContain("123456");
    expect(message.html).not.toContain("12<3456>");
    expect(message.text).not.toContain("<");
    expect(message.html).toContain("Works for the next hour.");
    expect(message.html).not.toContain("<!--");
    expect(message.text).toContain("Works for the next hour.");
    expect(message.html).toContain("Enter it in Alfred to sign in. Works for the next hour.");
    expect(message.html).toContain("Your sign-in code");
    expect(message.html).toContain("Didn’t ask for this? You can ignore this email.");
    expect(message.html).toContain(ALFRED_EMAIL_AVATAR_URL);
    expect(message.html).toContain('alt="Alfred"');
    expect(message.html).toContain("Alfred");
    expect(message.html).toContain("<table");
    expect(message.html).toContain("background-color:#ffffff");
    expect(message.html).not.toContain("localhost");
    expect(message.html).not.toContain("file:");
    expect(EMAIL_OTP_EXPIRY_SECONDS).toBe(3600);
    expect(formatEmailOtpExpiry(EMAIL_OTP_EXPIRY_SECONDS)).toBe("1 hour");
  });

  it("shows the code as one unbroken number, so a tap selects it and inboxes offer their own Copy code", async () => {
    const message = await otpEmail("42247789");
    expect(message.html).toMatch(/>42247789</);
    expect(otpExpiryLine("10 minutes")).toBe("Works for the next 10 minutes.");
  });

  it("keeps the code readable in Gmail's dark mode: white digits on a purple panel Gmail can't flip", async () => {
    const message = await otpEmail("42247789");
    const panel = message.html.slice(message.html.indexOf('class="alfred-code-panel"'));
    expect(panel).toMatch(/^[^>]*background-image:linear-gradient\(#6941c6, #6941c6\)/);
    expect(panel).toMatch(/class="alfred-code"[^>]*color:#ffffff/);
    expect(panel.slice(0, panel.indexOf("42247789"))).toContain("gmail-difference");
  });

  it("sends through the Resend API and keeps the key in the header", async () => {
    let captured: { url: string; authorization: string; body: { from: string; to: string[] } } | undefined;
    const result = await sendResendEmail(
      { apiKey: "test-key", from: "Alfred <alfred@example.com>" },
      { to: "person@example.com", subject: "Your Alfred code", text: "code", html: "<p>code</p>" },
      (async (url, init) => {
        captured = {
          url: String(url),
          authorization: new Headers(init?.headers).get("authorization") ?? "",
          body: JSON.parse(String(init?.body)),
        };
        return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
      }) as typeof fetch,
    );
    expect(result).toEqual({ ok: true });
    expect(captured?.url).toBe("https://api.resend.com/emails");
    expect(captured?.authorization).toBe("Bearer test-key");
    expect(captured?.body.from).toBe("Alfred <alfred@example.com>");
    expect(captured?.body.to).toEqual(["person@example.com"]);
  });

  it("creates a sign-in code without a password", async () => {
    const calls: GenerateLinkParams[] = [];
    const issued = await createEmailOtp("sign-in", "person@example.com", async (params) => {
      calls.push(params);
      return link(SIGN_IN_CODE, "magiclink");
    });
    expect(calls).toEqual([{ type: "magiclink", email: "person@example.com" }]);
    expect(issued).toEqual({ ok: true, code: SIGN_IN_CODE, verifyType: "magiclink" });
  });

  it("falls back to a sign-in code when the signup email already exists", async () => {
    const types: string[] = [];
    const issued = await createEmailOtp("sign-up", "person@example.com", async (params) => {
      types.push(params.type);
      if (params.type === "signup") {
        return { data: null, error: { message: "A user with this email address has already been registered" } } as unknown as GenerateLinkResponse;
      }
      return link(FALLBACK_CODE, "magiclink");
    });
    expect(types).toEqual(["signup", "magiclink"]);
    expect(issued).toEqual({ ok: true, code: FALLBACK_CODE, verifyType: "magiclink" });
  });

  it("hides provider details in public errors", () => {
    expect(publicOtpError("sign-in", "User not found")).toBe("No Alfred account uses that email.");
    expect(publicOtpError("sign-up", "already been registered")).toBe("That email already has an account. Sign in instead.");
    expect(publicOtpError("sign-in", "database timeout")).toBe("Alfred could not send that code.");
  });
});

function link(code: string, verificationType: "magiclink" | "signup"): GenerateLinkResponse {
  return {
    data: {
      properties: {
        action_link: "https://example.test/verify",
        email_otp: code,
        hashed_token: "hashed",
        redirect_to: "",
        verification_type: verificationType,
      },
      user: { id: "user-1" },
    },
    error: null,
  } as GenerateLinkResponse;
}

describe("the picture in every email", () => {
  it("comes from the live app even on staging, which mail apps can't get past Vercel's sign-in", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_ALFRED_APP_URL", "https://app.alfred-staging.designtechie.com");
    const { ALFRED_EMAIL_AVATAR_URL: staging } = await import("@/lib/email/otp-template");
    expect(staging).toBe("https://app.alfred.designtechie.com/email/alfred.png");
    vi.unstubAllEnvs();
  });
});
