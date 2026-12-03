"use client";

import { useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";
import type { ActionResult } from "../actions";

type EmailAction = (email: string) => Promise<ActionResult>;
export type WaitlistActionSet = { letIn: EmailAction; sendAgain: EmailAction; takeBack: EmailAction };

/**
 * Let in for someone waiting; Send again and Take back for someone invited without an account.
 * The actions come bound to the database the page shows.
 */
export function WaitlistActions({ email, state, actions }: { email: string; state: "waiting" | "invited"; actions: WaitlistActionSet }) {
  const { letIn, sendAgain, takeBack } = actions;
  const [busy, start] = useTransition();
  const [pressed, setPressed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (name: string, action: (email: string) => Promise<ActionResult>) => () => {
    setPressed(name);
    setError(null);
    start(async () => {
      const result = await action(email);
      if (!result.ok) setError(result.text);
    });
  };
  const button = (name: string, label: string, variant: "primary" | "soft" | "secondary", action: (email: string) => Promise<ActionResult>) => (
    <button type="button" className={buttonClassName({ variant })} disabled={busy} aria-busy={busy && pressed === name} onClick={run(name, action)}>
      {busy && pressed === name ? <Spinner className="size-4" /> : label}
    </button>
  );
  return (
    <div className="team-row-actions">
      {error ? <p className="team-error" role="alert">{error}</p> : null}
      {state === "waiting" ? button("let-in", "Let in", "primary", letIn) : (
        <>
          {button("send-again", "Send again", "soft", sendAgain)}
          {button("take-back", "Take back", "secondary", takeBack)}
        </>
      )}
    </div>
  );
}
