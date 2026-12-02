"use client";

import { useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";
import { sendInvite, type InviteResult } from "./actions";

const primary = buttonClassName({ variant: "primary", size: "md", className: "w-full" });

export function InviteForm({ token, email }: { token: string; email: string }) {
  const [result, setResult] = useState<InviteResult | null>(null);
  const [busy, startTransition] = useTransition();

  if (result?.kind === "sent") return <Done heading="Invite sent" email={result.email} line="They can create their account now." />;
  if (result?.kind === "not_emailed") return <Done heading="They’re in" email={result.email} line="The email didn’t send, so let them know yourself." />;
  if (result?.kind === "already") return <Done heading="Already invited" email={email} line="They can create their account now." />;

  return (
    <div className="auth-swap">
      <header>
        <h1 className="auth-heading">Let them in?</h1>
        <p className="auth-sub break-all">{email}</p>
      </header>
      <form
        className="auth-form"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => setResult(await sendInvite(token)));
        }}
      >
        <div className="auth-feedback" aria-live="polite">
          {result?.kind === "error" ? <p className="text-sm leading-5 text-danger" role="alert">{result.text}</p> : null}
        </div>
        <button type="submit" disabled={busy} aria-busy={busy} aria-label="Send invite" className={primary}>
          {busy ? <Spinner className="size-4" /> : "Send invite"}
        </button>
      </form>
    </div>
  );
}

function Done({ heading, email, line }: { heading: string; email: string; line: string }) {
  return (
    <div className="auth-swap" role="status">
      <header>
        <h1 className="auth-heading">{heading}</h1>
        <p className="auth-sub break-all">{email}</p>
        <p className="auth-sub">{line}</p>
      </header>
    </div>
  );
}
