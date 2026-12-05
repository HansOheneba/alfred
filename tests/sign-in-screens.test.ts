import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { AuthForm } from "@/app/auth-form";
import { EMAIL_OTP_LENGTH } from "@/lib/auth/email-otp";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));

const render = (props: Parameters<typeof AuthForm>[0]) => renderToStaticMarkup(createElement(AuthForm, props));

describe("sign in as designed", () => {
  it("opens on Welcome back with an email code, a way to use a password, and Get started", () => {
    const markup = render({ mode: "sign-in" });
    expect(markup).toContain("Welcome back");
    expect(markup).toContain("Send me a code");
    expect(markup).toContain("Sign in with a password");
    expect(markup).toContain("New to Alfred?");
    expect(markup).toContain('href="/signup"');
    // The old phone-only extras are gone
    expect(markup).not.toContain("Email code");
    expect(markup).not.toContain("No password needed");
    expect(markup).not.toContain("Been invited?");
  });

  it("shows the password screen with Show, Forgot password? and a way back to the code", () => {
    const markup = render({ mode: "sign-in", preview: { screen: "credentials", method: "password", email: "ama@example.com", code: "" } });
    expect(markup).toContain('type="password"');
    expect(markup).toContain('autoComplete="current-password"');
    expect(markup).toContain(">Show<");
    expect(markup).toContain("Forgot password?");
    expect(markup).toContain("Use an email code instead");
  });

  it("asks people to check their email, one box per digit", () => {
    const markup = render({ mode: "sign-in", preview: { screen: "verify", email: "ama@example.com", code: "481" } });
    expect(markup).toContain("Check your email");
    expect(markup).toContain("ama@example.com");
    expect(markup).toContain('autoComplete="one-time-code"');
    expect(markup.match(/<span( class="on")?>[0-9]?<\/span>/g)?.length).toBe(EMAIL_OTP_LENGTH);
    expect(markup).toContain("Send a new code");
    expect(markup).toContain('aria-label="Use a different email"');
  });

  it("creates an account without offering a password", () => {
    const markup = render({ mode: "sign-up" });
    expect(markup).toContain("Create an account");
    expect(markup).toContain("Send me a code");
    expect(markup).not.toContain("Sign in with a password");
    expect(markup).toContain("Already have an account?");
    expect(markup).toContain('href="/login"');
  });
});
