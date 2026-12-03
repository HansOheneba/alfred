"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { AuthScreen } from "@/app/components/auth-screen";
import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";
import { Field, inputClass } from "@/app/components/ui";
import { Icon } from "@/app/onboarding/parts";
import { askForTeamCode, enterTeamCode } from "./sign-in-actions";

const primary = buttonClassName({ variant: "primary", size: "md", className: "w-full" });

/** The back office's own sign-in: email, then the code sent to it. Separate from Alfred accounts. */
export function TeamSignIn() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [screen, setScreen] = useState<"email" | "code">("email");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => { if (screen === "code") codeRef.current?.focus(); }, [screen]);

  async function send() {
    setBusy(true);
    setError("");
    const result = await askForTeamCode(email);
    setBusy(false);
    if (!result.ok) return setError(result.text);
    setCode("");
    setScreen("code");
  }

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await enterTeamCode(email, code);
    if (!result.ok) {
      setBusy(false);
      return setError(result.text);
    }
    // A full load, so every part of the page is read again with the pass.
    window.location.reload();
  }

  const feedback = <div className="auth-feedback" aria-live="polite">{error ? <p className="text-sm leading-5 text-danger" role="alert">{error}</p> : null}</div>;

  if (screen === "code") {
    return (
      <AuthScreen verify>
        <div className="auth-swap auth-verify">
          <button type="button" className="auth-back" disabled={busy} onClick={() => { setError(""); setScreen("email"); }} aria-label="Use a different email">
            <Icon name="caret-left" />
            <span className="auth-only-web">Use a different email</span>
          </button>
          <header>
            <h1 className="auth-heading">Check your email</h1>
            <p className="auth-sub break-all">{email}</p>
          </header>
          <form className="auth-form" onSubmit={check} aria-busy={busy}>
            <div className="auth-code">
              <Field label="Code">
                <input
                  ref={codeRef} id={`${id}-code`} name="code" inputMode="numeric" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false}
                  required pattern="[0-9]{6}" value={code} aria-invalid={error ? true : undefined}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  className={inputClass}
                />
              </Field>
              <div className="auth-digits" aria-hidden="true">
                {Array.from({ length: 6 }, (_, index) => <span key={index}>{code[index] ?? ""}</span>)}
              </div>
            </div>
            {feedback}
            <button type="submit" disabled={busy} aria-busy={busy} aria-label="Sign in" className={`${primary} auth-submit`}>
              {busy ? <Spinner className="size-4" /> : "Sign in"}
            </button>
            <button type="button" className="auth-link auth-resend" disabled={busy} onClick={() => void send()}>Send a new code</button>
          </form>
        </div>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen>
      <div className="auth-swap">
        <h1 className="auth-heading">Back office</h1>
        <form className="auth-form" onSubmit={(event) => { event.preventDefault(); void send(); }} aria-busy={busy}>
          <Field label="Email">
            <input
              id={`${id}-email`} name="email" type="email" autoComplete="email" placeholder="you@example.com" autoCapitalize="none" autoCorrect="off"
              spellCheck={false} required value={email} aria-invalid={error ? true : undefined} onChange={(event) => setEmail(event.target.value)} className={inputClass}
            />
          </Field>
          {feedback}
          <button type="submit" disabled={busy} aria-busy={busy} className={primary}>
            {busy ? <Spinner className="size-4" /> : "Send me a code"}
          </button>
        </form>
      </div>
    </AuthScreen>
  );
}
