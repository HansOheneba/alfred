"use client";

import { useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { BusyLabel } from "@/app/components/status";
import { stopEmails, type StopResult } from "./actions";

/** Asks once, so a mail app opening the link to check it never turns anything off. */
export function StopForm({ token }: { token: string }) {
  const [result, setResult] = useState<StopResult | null>(null);
  const [busy, start] = useTransition();

  if (result === "stopped") {
    return (
      <div className="auth-swap" role="status">
        <header>
          <h1 className="auth-heading">You won’t get these emails</h1>
          <p className="auth-sub">Turn them back on in Settings, under Notifications.</p>
        </header>
      </div>
    );
  }
  if (result === "unknown") {
    return (
      <div className="auth-swap" role="status">
        <header><h1 className="auth-heading">This link doesn’t work</h1></header>
      </div>
    );
  }
  return (
    <div className="auth-swap">
      <header>
        <h1 className="auth-heading">Stop news emails from Alfred?</h1>
      </header>
      <form className="auth-form" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); start(async () => setResult(await stopEmails(token))); }}>
        <div className="auth-feedback" aria-live="polite">
          {result === "failed" ? <p className="text-sm leading-5 text-danger" role="alert">That didn’t go through. Try again in a minute.</p> : null}
        </div>
        <button type="submit" disabled={busy} aria-busy={busy} className={buttonClassName({ variant: "primary", size: "md", className: "w-full" })}>
          <BusyLabel busy={busy}>Stop these emails</BusyLabel>
        </button>
      </form>
    </div>
  );
}
