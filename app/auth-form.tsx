"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore, useTransition, type FormEvent, type RefObject } from "react";
import { useRouter } from "next/navigation";

import { AuthScreen } from "@/app/components/auth-screen";
import { BusyLabel, Spinner } from "@/app/components/status";
import { PasswordRules } from "@/app/components/password-rules";
import { buttonClassName } from "@/app/components/button-styles";
import { Field, inputClass } from "@/app/components/ui";
import { Icon } from "@/app/onboarding/parts";
import { EMAIL_OTP_LENGTH, emailOtpDigits } from "@/lib/auth/email-otp";
import { googleSignInError, googleSignInOn } from "@/lib/auth/google";
import { passwordProblem } from "@/lib/auth/password-rules";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { forgetPictures } from "@/app/chat/kept-pictures";
import { paymentSignInReturn } from "@/app/chat/payment-link";

type AuthMode = "sign-in" | "sign-up";
type Method = "code" | "password";
type Screen = "credentials" | "verify" | "new-password";
type Action = "send" | "resend" | "verify" | "password" | "google" | "save";

const TEAM_RETURN = /^\/(?:invite\/[0-9a-f]{64}|(?:team\/)?(?:waitlist|feedback|usage|log))$/;

export function signInReturn(value: unknown): string {
  return typeof value === "string" && TEAM_RETURN.test(value) ? value : paymentSignInReturn(value);
}

type OtpResponse = {
  ok?: boolean;
  text?: string;
};

export function AuthForm({ mode, returnTo, preview }: {
  mode: AuthMode;
  returnTo?: string;
  preview?: { screen: Screen; email: string; code: string; method?: Method };
}) {
  const router = useRouter();
  const signUp = mode === "sign-up";
  const [email, setEmail] = useState(preview?.email ?? "");
  const [code, setCode] = useState(preview?.code ?? "");
  const [codeFocused, setCodeFocused] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [method, setMethod] = useState<Method>(preview?.method ?? "code");
  const [screen, setScreen] = useState<Screen>(preview?.screen ?? "credentials");
  const [resetting, setResetting] = useState(false);
  const [typedError, setError] = useState("");
  const returned = useSyncExternalStore(noSubscribe, returnedError, () => null);
  const [returnedSeen, setReturnedSeen] = useState(false);
  const error = typedError || (returnedSeen ? "" : googleSignInError(returned) ?? "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const [navigating, startNavigation] = useTransition();
  const working = busy !== null || navigating;
  const spins = (action: Action) => busy === action || (navigating && (action === "verify" || action === "password" || action === "save"));
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const seen = useRef(`${screen}:${method}`);
  const fieldId = useId();
  const previewing = Boolean(preview);

  // Signed out, so the next person at this browser finds none of the last one's pictures.
  useEffect(() => {
    if (!previewing) void forgetPictures();
  }, [previewing]);

  useEffect(() => {
    const now = `${screen}:${method}`;
    if (seen.current === now) return;
    seen.current = now;
    if (screen === "verify") codeRef.current?.focus();
    else if (screen === "new-password") passwordRef.current?.focus();
    else if (method === "password" && email) passwordRef.current?.focus();
    else emailRef.current?.focus();
  }, [screen, method, email]);

  function clearFeedback() {
    setError("");
    setReturnedSeen(true);
    setNotice("");
  }

  async function issueCode(reset = resetting): Promise<boolean> {
    const response = await fetch("/api/auth/otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, mode: reset ? "reset" : mode }),
    });
    const body = (await response.json()) as OtpResponse;
    if (!response.ok || !body.ok) {
      setError(body.text || "Alfred could not send that code.");
      return false;
    }
    return true;
  }

  async function sendCode(reset = false) {
    setBusy("send");
    clearFeedback();
    setResetting(reset);
    try {
      if (!(await issueCode(reset))) return;
      setCode("");
      setScreen("verify");
    } catch {
      setError("Alfred could not reach the sign-in service.");
    } finally {
      setBusy(null);
    }
  }

  function onRequestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendCode();
  }

  async function onResend() {
    setBusy("resend");
    clearFeedback();
    try {
      if (!(await issueCode())) return;
      setCode("");
      setNotice("A new code is on its way.");
      codeRef.current?.focus();
    } catch {
      setError("Alfred could not reach the sign-in service.");
    } finally {
      setBusy(null);
    }
  }

  function goOn() {
    startNavigation(() => {
      router.push(signInReturn(returnTo));
      router.refresh();
    });
  }

  async function onVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("verify");
    clearFeedback();
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: "email" });
      if (verifyError) {
        setError(verifyError.message);
        return;
      }
      if (resetting) {
        setPassword("");
        setScreen("new-password");
        return;
      }
      goOn();
    } catch {
      setError("Alfred could not reach the sign-in service.");
    } finally {
      setBusy(null);
    }
  }

  async function onPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("password");
    clearFeedback();
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        setError(signInError.message);
        return;
      }
      goOn();
    } catch {
      setError("Alfred could not reach the sign-in service.");
    } finally {
      setBusy(null);
    }
  }

  async function onNewPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearFeedback();
    const unfit = passwordProblem(password);
    if (unfit) return setError(unfit);
    setBusy("save");
    try {
      const response = await fetch("/api/account/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const body = (await response.json()) as OtpResponse & { step?: string };
      if (body.step === "saved") return goOn();
      setError(body.step === "code" ? "That took too long. Go back and ask for a new code." : body.text || "Couldn’t save");
    } catch {
      setError("Alfred could not reach the sign-in service.");
    } finally {
      setBusy(null);
    }
  }

  async function onGoogle() {
    setBusy("google");
    clearFeedback();
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (oauthError) {
        setError("Alfred couldn't open Google sign-in. Try again or use your email.");
        setBusy(null);
      }
    } catch {
      setError("Alfred could not reach the sign-in service.");
      setBusy(null);
    }
  }

  function chooseMethod(next: Method) {
    setMethod(next);
    setPassword("");
    clearFeedback();
  }

  function forgotPassword() {
    if (emailRef.current?.reportValidity()) void sendCode(true);
  }

  const invalid = error ? true : undefined;
  const changeEmail = () => {
    setCode("");
    clearFeedback();
    setScreen("credentials");
  };
  const google = googleSignInOn() ? (
    <>
      <div className="auth-or" aria-hidden="true"><span>or</span></div>
      <button type="button" disabled={working} aria-busy={spins("google")} onClick={() => void onGoogle()} className={googleButtonClass}>
        {spins("google") ? <Spinner className="size-5" /> : <GoogleMark />}
        Continue with Google
      </button>
    </>
  ) : null;

  if (screen === "verify") {
    return (
      <AuthScreen verify>
        <div className="auth-swap auth-verify">
          <button type="button" className="auth-back" disabled={working} onClick={changeEmail} aria-label="Use a different email">
            <Icon name="caret-left" />
            <span className="auth-only-web">Use a different email</span>
          </button>
          <header>
            <h1 className="auth-heading">Check your email</h1>
            <p className="auth-sub break-all">{email}</p>
          </header>
          <form className="auth-form" onSubmit={onVerify} aria-busy={working}>
            <div className="auth-code">
              <Field label="Code">
                <input
                  ref={codeRef}
                  id={`${fieldId}-code`}
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  pattern={`[0-9]{${EMAIL_OTP_LENGTH}}`}
                  title={`Enter the ${EMAIL_OTP_LENGTH} digit code from your email.`}
                  value={code}
                  aria-invalid={invalid}
                  onChange={(event) => setCode(emailOtpDigits(event.target.value))}
                  onFocus={() => setCodeFocused(true)}
                  onBlur={() => setCodeFocused(false)}
                  className={inputClass}
                />
              </Field>
              <div className="auth-digits" aria-hidden="true">
                {Array.from({ length: EMAIL_OTP_LENGTH }, (_, index) => (
                  <span key={index} className={codeFocused && index === Math.min(code.length, EMAIL_OTP_LENGTH - 1) ? "on" : undefined}>{code[index] ?? ""}</span>
                ))}
              </div>
            </div>
            <Feedback error={error} notice={notice} />
            <button type="submit" disabled={working} aria-busy={spins("verify")} className={`${primaryButtonClass} auth-submit`}>
              <BusyLabel busy={spins("verify")}>{signUp ? "Create account" : resetting ? "Continue" : "Sign in"}</BusyLabel>
            </button>
            <button type="button" className="auth-link auth-resend" disabled={working} aria-busy={spins("resend")} onClick={() => void onResend()}>
              <BusyLabel busy={spins("resend")}>Send a new code</BusyLabel>
            </button>
          </form>
        </div>
      </AuthScreen>
    );
  }

  const passwordField = (autoComplete: "current-password" | "new-password") => (
    <div className="auth-password">
      <Field label={autoComplete === "new-password" ? "New password" : "Password"}>
        <input
          ref={passwordRef}
          id={`${fieldId}-password`}
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete={autoComplete}
          required
          aria-describedby={autoComplete === "new-password" ? "password-rules" : undefined}
          value={password}
          aria-invalid={invalid}
          onChange={(event) => setPassword(event.target.value)}
          className={inputClass}
        />
      </Field>
      <button type="button" className="auth-show" aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>
        {showPassword ? "Hide" : "Show"}
      </button>
    </div>
  );

  if (screen === "new-password") {
    return (
      <AuthScreen verify>
        <div className="auth-swap auth-verify">
          <button type="button" className="auth-back" disabled={working} onClick={changeEmail} aria-label="Start again">
            <Icon name="caret-left" />
            <span className="auth-only-web">Start again</span>
          </button>
          <header>
            <h1 className="auth-heading">Set a new password</h1>
            <p className="auth-sub break-all">{email}</p>
          </header>
          <form className="auth-form" onSubmit={onNewPassword} aria-busy={working}>
            {passwordField("new-password")}
            <PasswordRules password={password} />
            <Feedback error={error} notice={notice} />
            <button type="submit" disabled={working} aria-busy={spins("save")} className={`${primaryButtonClass} auth-submit`}>
              <BusyLabel busy={spins("save")}>Save password</BusyLabel>
            </button>
          </form>
        </div>
      </AuthScreen>
    );
  }

  const agree = (
    <p className="auth-agree">
      By continuing, you agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy</a>.
    </p>
  );

  return (
    <AuthScreen>
      <div key={method} className="auth-swap">
        <h1 className="auth-heading">{signUp ? "Create an account" : "Welcome back"}</h1>
        {method === "password" && !signUp ? (
          <form className="auth-form" onSubmit={onPassword} aria-busy={working}>
            <EmailField id={`${fieldId}-email`} email={email} invalid={invalid} inputRef={emailRef} onChange={setEmail} />
            {passwordField("current-password")}
            <button type="button" className="auth-link auth-forgot" disabled={working} onClick={forgotPassword}>
              Forgot password?
            </button>
            <Feedback error={error} notice={notice} />
            <button type="submit" disabled={working} aria-busy={spins("password")} className={primaryButtonClass}>
              <BusyLabel busy={spins("password")}>Sign in</BusyLabel>
            </button>
            {google}
            <button type="button" className="auth-link auth-switch" disabled={working} onClick={() => chooseMethod("code")}>
              Use an email code instead
            </button>
            {agree}
          </form>
        ) : (
          <form className="auth-form" onSubmit={onRequestCode} aria-busy={working}>
            <EmailField id={`${fieldId}-email`} email={email} invalid={invalid} inputRef={emailRef} onChange={setEmail} />
            <Feedback error={error} notice={notice} />
            <button type="submit" disabled={working} aria-busy={spins("send")} className={primaryButtonClass}>
              <BusyLabel busy={spins("send")}>Send me a code</BusyLabel>
            </button>
            {google}
            {signUp ? null : (
              <button type="button" className="auth-link auth-switch" disabled={working} onClick={() => chooseMethod("password")}>
                Sign in with a password
              </button>
            )}
            {agree}
          </form>
        )}
      </div>
      <p className="auth-footer">
        {signUp ? "Already have an account?" : "New to Alfred?"}{" "}
        <Link href={signUp ? "/login" : "/signup"}>{signUp ? "Sign in" : "Get started"}</Link>
      </p>
    </AuthScreen>
  );
}

function EmailField({
  id,
  email,
  invalid,
  inputRef,
  onChange,
}: {
  id: string;
  email: string;
  invalid: true | undefined;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
}) {
  return (
    <Field label="Email">
      <input
        ref={inputRef}
        id={id}
        name="email"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        value={email}
        aria-invalid={invalid}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    </Field>
  );
}

function Feedback({ error, notice }: { error: string; notice: string }) {
  return (
    <div className="auth-feedback" aria-live="polite">
      {error ? (
        <p className="text-sm leading-5 text-danger" role="alert">
          {error}
        </p>
      ) : notice ? (
        <p className="text-sm leading-5 text-success" role="status">
          {notice}
        </p>
      ) : null}
    </div>
  );
}

const noSubscribe = () => () => {};
const returnedError = () => new URLSearchParams(window.location.search).get("error");

function GoogleMark() {
  return (
    <svg className="auth-google-mark" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

const primaryButtonClass = buttonClassName({ variant: "primary", size: "md", className: "w-full" });
const googleButtonClass = buttonClassName({ variant: "secondary", size: "md", className: "auth-google w-full" });
