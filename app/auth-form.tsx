"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type FormEvent, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";

import { AuthScreen } from "@/app/components/auth-screen";
import { Spinner } from "@/app/components/status";
import { buttonClassName } from "@/app/components/button-styles";
import { Field, inputClass } from "@/app/components/ui";
import { Icon } from "@/app/onboarding/parts";
import { googleSignInError, googleSignInOn } from "@/lib/auth/google";
import type { OtpVerifyType } from "@/lib/auth/issue-otp";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { paymentSignInReturn } from "@/app/chat/payment-link";

type AuthMode = "sign-in" | "sign-up";
type Method = "code" | "password";
type Screen = "credentials" | "verify" | "recover";

type OtpResponse = {
  ok?: boolean;
  text?: string;
  verifyType?: OtpVerifyType;
};

function isVerifyType(value: string | undefined): value is OtpVerifyType {
  return value === "magiclink" || value === "signup";
}

export function AuthForm({ mode, returnTo, preview }: {
  mode: AuthMode;
  returnTo?: string;
  /** For the design preview only: open on a given screen with sample values. */
  preview?: { screen: Screen; email: string; code: string };
}) {
  const router = useRouter();
  const signUp = mode === "sign-up";
  const [email, setEmail] = useState(preview?.email ?? "");
  const [code, setCode] = useState(preview?.code ?? "");
  const [codeFocused, setCodeFocused] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [method, setMethod] = useState<Method>("code");
  const [screen, setScreen] = useState<Screen>(preview?.screen ?? "credentials");
  const [recovery, setRecovery] = useState(false);
  const [verifyType, setVerifyType] = useState<OtpVerifyType>("magiclink");
  const [typedError, setError] = useState("");
  // Back from Google with a problem: the callback says which in the address.
  const returned = useSyncExternalStore(noSubscribe, returnedError, () => null);
  const [returnedSeen, setReturnedSeen] = useState(false);
  const error = typedError || (returnedSeen ? "" : googleSignInError(returned) ?? "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const seenScreen = useRef(screen);
  const fieldId = useId();

  useEffect(() => {
    if (seenScreen.current === screen) return;
    seenScreen.current = screen;
    if (screen === "verify") codeRef.current?.focus();
    else emailRef.current?.focus();
  }, [screen]);

  function clearFeedback() {
    setError("");
    setReturnedSeen(true);
    setNotice("");
  }

  async function issueCode(): Promise<OtpVerifyType | null> {
    const response = await fetch("/api/auth/otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, mode }),
    });
    const body = (await response.json()) as OtpResponse;
    if (!response.ok || !body.ok || !isVerifyType(body.verifyType)) {
      setError(body.text || "Alfred could not send that code.");
      return null;
    }
    return body.verifyType;
  }

  async function onRequestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    clearFeedback();
    try {
      const issued = await issueCode();
      if (!issued) return;
      setVerifyType(issued);
      setCode("");
      if (screen !== "recover") setRecovery(false);
      setScreen("verify");
    } catch {
      setError("Alfred could not reach the sign-in service.");
    } finally {
      setBusy(false);
    }
  }

  async function onResend() {
    setBusy(true);
    clearFeedback();
    try {
      const issued = await issueCode();
      if (!issued) return;
      setVerifyType(issued);
      setCode("");
      setNotice("A new code is on its way.");
      codeRef.current?.focus();
    } catch {
      setError("Alfred could not reach the sign-in service.");
    } finally {
      setBusy(false);
    }
  }

  async function onVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    clearFeedback();
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email,
        token: code.trim(),
        type: verifyType,
      });
      if (verifyError) {
        setError(verifyError.message);
        return;
      }
      router.push(paymentSignInReturn(returnTo));
      router.refresh();
    } catch {
      setError("Alfred could not reach the sign-in service.");
    } finally {
      setBusy(false);
    }
  }

  async function onPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    clearFeedback();
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        setError(signInError.message);
        return;
      }
      router.push(paymentSignInReturn(returnTo));
      router.refresh();
    } catch {
      setError("Alfred could not reach the sign-in service.");
    } finally {
      setBusy(false);
    }
  }

  async function onGoogle() {
    setBusy(true);
    clearFeedback();
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      // On success the browser is already leaving for Google.
      if (oauthError) {
        setError("Alfred couldn't open Google sign-in. Try again or use your email.");
        setBusy(false);
      }
    } catch {
      setError("Alfred could not reach the sign-in service.");
      setBusy(false);
    }
  }

  function chooseMethod(next: Method) {
    if (next === method) return;
    setMethod(next);
    setRecovery(false);
    clearFeedback();
  }

  const invalid = error ? true : undefined;
  const changeEmail = () => {
    setCode("");
    clearFeedback();
    setScreen(recovery ? "recover" : "credentials");
  };
  // On the web the code shows as one box per digit, with the next one to fill outlined.
  const boxes = Math.max(6, code.length);

  return (
    <AuthScreen mode={mode}>
      <div key={screen} className="auth-swap">
        {screen === "verify" ? (
          <button type="button" className="auth-back auth-only-web" disabled={busy} onClick={changeEmail}>
            <Icon name="caret-left" />
            Use a different email
          </button>
        ) : null}
        <ScreenHeading screen={screen} method={method} recovery={recovery} signUp={signUp} email={email} />
        {screen === "credentials" && !signUp ? <MethodSwitch method={method} disabled={busy} onChange={chooseMethod} /> : null}
        {screen === "verify" ? (
          <form className="auth-form mt-8 flex flex-col gap-5" onSubmit={onVerify} aria-busy={busy}>
            <div className="auth-code">
            <Field label="Code" hint="From the email Alfred just sent.">
              <input
                ref={codeRef}
                id={`${fieldId}-code`}
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoCapitalize="none"
                spellCheck={false}
                required
                pattern="[0-9]{6,8}"
                title="Enter the 6 to 8 digit code from your email."
                value={code}
                aria-invalid={invalid}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 8))}
                onFocus={() => setCodeFocused(true)}
                onBlur={() => setCodeFocused(false)}
                className={`${inputClass} text-center text-lg tabular-nums tracking-[0.18em]`}
              />
            </Field>
            <div className="auth-digits auth-only-web" aria-hidden="true">
              {Array.from({ length: boxes }, (_, index) => (
                <span key={index} className={codeFocused && index === Math.min(code.length, boxes - 1) ? "on" : undefined}>{code[index] ?? ""}</span>
              ))}
            </div>
            </div>
            <Feedback error={error} notice={notice} />
            <button type="submit" disabled={busy} aria-busy={busy} aria-label={signUp ? "Create account" : "Sign in"} className={primaryButtonClass}>
              {busy ? <Spinner className="size-4" /> : signUp ? "Create account" : "Sign in"}
            </button>
            <div className="auth-links flex items-center justify-between gap-4">
              <QuietButton disabled={busy} onClick={() => void onResend()}>
                <Swap phone="Resend code" web="Send a new code" />
              </QuietButton>
              <QuietButton className="auth-only-phone" disabled={busy} onClick={changeEmail}>
                Change email
              </QuietButton>
            </div>
          </form>
        ) : screen === "recover" ? (
          <form className="auth-form mt-8 flex flex-col gap-5" onSubmit={onRequestCode} aria-busy={busy}>
            <EmailField id={`${fieldId}-email`} email={email} invalid={invalid} inputRef={emailRef} onChange={setEmail} />
            <Feedback error={error} notice={notice} />
            <button type="submit" disabled={busy} aria-busy={busy} aria-label="Send code" className={primaryButtonClass}>
              {busy ? <Spinner className="size-4" /> : "Send code"}
            </button>
            <QuietButton
              disabled={busy}
              onClick={() => {
                setMethod("password");
                setRecovery(false);
                clearFeedback();
                setScreen("credentials");
              }}
            >
              Back to password
            </QuietButton>
          </form>
        ) : method === "password" ? (
          <form className="auth-form mt-8 flex flex-col gap-5" onSubmit={onPassword} aria-busy={busy}>
            <EmailField id={`${fieldId}-email`} email={email} invalid={invalid} inputRef={emailRef} onChange={setEmail} />
            <Field label="Password" hint="At least 8 characters.">
              <div className="relative">
                <input
                  id={`${fieldId}-password`}
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  minLength={8}
                  value={password}
                  aria-invalid={invalid}
                  onChange={(event) => setPassword(event.target.value)}
                  className={`${inputClass} alfred-input--password`}
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute inset-y-0 right-0 min-h-11 min-w-11 px-3 text-xs font-medium text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </Field>
            <div className="-mt-2 flex justify-end">
              <QuietButton
                disabled={busy}
                onClick={() => {
                  setRecovery(true);
                  clearFeedback();
                  setScreen("recover");
                }}
              >
                Forgot password?
              </QuietButton>
            </div>
            <Feedback error={error} notice={notice} />
            <button type="submit" disabled={busy} aria-busy={busy} aria-label="Sign in" className={primaryButtonClass}>
              {busy ? <Spinner className="size-4" /> : "Sign in"}
            </button>
          </form>
        ) : (
          <form className="auth-form mt-8 flex flex-col gap-5" onSubmit={onRequestCode} aria-busy={busy}>
            <EmailField id={`${fieldId}-email`} email={email} invalid={invalid} inputRef={emailRef} onChange={setEmail} />
            <Feedback error={error} notice={notice} />
            <button type="submit" disabled={busy} aria-busy={busy} aria-label={busy ? "Send code" : undefined} className={primaryButtonClass}>
              {busy ? <Spinner className="size-4" /> : <Swap phone="Send code" web="Send me a code" />}
            </button>
            {!signUp && googleSignInOn() ? (
              <>
                <div className="auth-or" aria-hidden="true"><span>or</span></div>
                <button type="button" disabled={busy} onClick={() => void onGoogle()} className={googleButtonClass}>
                  <GoogleMark />
                  Continue with Google
                </button>
              </>
            ) : null}
          </form>
        )}
      </div>
      {signUp ? (
        <p className={`auth-footer mt-8 text-sm text-muted${screen === "credentials" ? "" : " auth-only-phone"}`}>
          Already have an account?{" "}
          <Link href="/login" className={textLinkClass}>
            Sign in
          </Link>
        </p>
      ) : (
        <p className={`auth-footer mt-8 text-sm text-muted${screen === "credentials" ? "" : " auth-only-phone"}`}>
          <Swap phone="Been invited?" web="New to Alfred?" />{" "}
          <Link href="/signup" className={textLinkClass}>
            <Swap phone="Create an account" web="Get started" />
          </Link>
        </p>
      )}
    </AuthScreen>
  );
}

function ScreenHeading({
  screen,
  method,
  recovery,
  signUp,
  email,
}: {
  screen: Screen;
  method: Method;
  recovery: boolean;
  signUp: boolean;
  email: string;
}) {
  if (screen === "verify") {
    return (
      <header>
        <h1 className={headingClass}><Swap phone="Enter your code" web="Check your email" /></h1>
        <p className="auth-sub auth-only-web break-all">{email}</p>
        <p className={`${supportClass} auth-only-phone`}>
          We sent it to <span className="break-all text-ink">{email}</span>.
          {recovery ? " After you sign in, set a new password in Settings." : signUp ? "" : " It expires shortly."}
        </p>
      </header>
    );
  }
  if (screen === "recover") {
    return (
      <header>
        <h1 className={headingClass}>Forgot your password?</h1>
        <p className={supportClass}>We&apos;ll email you a sign-in code. Once you&apos;re in, set a new password in Settings.</p>
      </header>
    );
  }
  if (signUp) {
    return (
      <header>
        <h1 className={headingClass}>Create an account</h1>
        <p className={supportClass}>We&apos;ll email you a code. You can set a password later in Settings.</p>
      </header>
    );
  }
  if (method === "password") {
    return (
      <header>
        <h1 className={headingClass}>Sign in</h1>
        <p className={supportClass}>Use the email and password on your account.</p>
      </header>
    );
  }
  return (
    <header>
      <h1 className={headingClass}><Swap phone="Sign in" web="Welcome back" /></h1>
      <p className={`${supportClass} auth-only-phone`}>We&apos;ll email you a code. No password needed.</p>
    </header>
  );
}

function MethodSwitch({ method, disabled, onChange }: { method: Method; disabled: boolean; onChange: (method: Method) => void }) {
  return (
    <div className="auth-method mt-6 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 ring-1 ring-line" role="group" aria-label="Sign-in method">
      <MethodButton pressed={method === "code"} disabled={disabled} onClick={() => onChange("code")}>
        Email code
      </MethodButton>
      <MethodButton pressed={method === "password"} disabled={disabled} onClick={() => onChange("password")}>
        Password
      </MethodButton>
    </div>
  );
}

function MethodButton({
  pressed,
  disabled,
  onClick,
  children,
}: {
  pressed: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`h-11 rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 ${
        pressed ? "bg-bg text-ink ring-1 ring-accent/70" : "text-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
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
    <div className="auth-feedback min-h-5" aria-live="polite">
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

/** Words that differ between the phone and web designs; only one shows at a time. */
function Swap({ phone, web }: { phone: string; web: string }) {
  return (
    <>
      <span className="auth-only-phone">{phone}</span>
      <span className="auth-only-web">{web}</span>
    </>
  );
}

const noSubscribe = () => () => {};
const returnedError = () => new URLSearchParams(window.location.search).get("error");

/** Google's own G, as Google asks sign-in buttons to show it. */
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

function QuietButton({ children, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...props} type="button" className={className ? `${quietButtonClass} ${className}` : quietButtonClass}>
      {children}
    </button>
  );
}

const headingClass = "auth-heading font-display text-[1.65rem] font-medium leading-tight tracking-tight text-ink";
const supportClass = "mt-2 text-sm leading-6 text-muted";
const primaryButtonClass = buttonClassName({ variant: "primary", size: "md", className: "w-full" });
const googleButtonClass = buttonClassName({ variant: "secondary", size: "md", className: "auth-google w-full" });
const quietButtonClass = buttonClassName({ variant: "ghost", size: "sm" });
const textLinkClass = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
