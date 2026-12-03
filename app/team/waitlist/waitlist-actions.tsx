"use client";

import { useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";
import type { ActionResult } from "../actions";
import { Confirm } from "../confirm";

type EmailAction = (email: string) => Promise<ActionResult>;
export type WaitlistActionSet = { letIn: EmailAction; sendAgain: EmailAction; takeBack: EmailAction; decline: EmailAction };

/**
 * Decline and Let in for someone waiting; Send again, Take back and Decline for someone invited
 * without an account. The actions come bound to the database the page shows.
 */
export function WaitlistActions({ email, state, actions }: { email: string; state: "waiting" | "invited"; actions: WaitlistActionSet }) {
  const { letIn, sendAgain, takeBack, decline } = actions;
  const [busy, start] = useTransition();
  const [pressed, setPressed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (name: string, action: EmailAction) => () => {
    setPressed(name);
    setError(null);
    start(async () => {
      const result = await action(email);
      if (!result.ok) setError(result.text);
    });
  };
  const button = (name: string, label: string, variant: "primary" | "soft" | "secondary", action: EmailAction) => (
    <button type="button" className={buttonClassName({ variant })} disabled={busy} aria-busy={busy && pressed === name} onClick={run(name, action)}>
      {busy && pressed === name ? <Spinner className="size-4" /> : label}
    </button>
  );
  return (
    <div className="team-row-actions">
      {error ? <p className="team-error" role="alert">{error}</p> : null}
      {state === "waiting" ? (
        <>
          {button("decline", "Decline", "secondary", decline)}
          {button("let-in", "Let in", "primary", letIn)}
        </>
      ) : (
        <>
          {button("send-again", "Send again", "soft", sendAgain)}
          {button("take-back", "Take back", "secondary", takeBack)}
          {button("decline", "Decline", "secondary", decline)}
        </>
      )}
    </div>
  );
}

const people = (count: number) => (count === 1 ? "1 person" : `${count} people`);

/** "Decline everyone" and "Let everyone in" above the waiting list, each asking once with the count. */
export function EveryoneActions({ count, letInMany, declineMany }: {
  count: number;
  letInMany: () => Promise<ActionResult>;
  declineMany: () => Promise<ActionResult>;
}) {
  const [asking, setAsking] = useState<"let-in" | "decline" | null>(null);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const ask = (which: "let-in" | "decline") => () => { setError(null); setAsking(which); };
  const confirm = () => start(async () => {
    const result = await (asking === "let-in" ? letInMany() : declineMany());
    if (result.ok) setAsking(null);
    else setError(result.text);
  });
  return (
    <>
      <button type="button" className={buttonClassName({ variant: "secondary" })} onClick={ask("decline")}>Decline everyone</button>
      <button type="button" className={buttonClassName({ variant: "primary" })} onClick={ask("let-in")}>Let everyone in</button>
      <Confirm
        open={asking !== null} busy={busy} error={error}
        title={asking === "decline" ? `Decline ${people(count)}?` : `Let ${people(count)} in?`}
        confirm={asking === "decline" ? `Decline ${count}` : `Let ${count} in`}
        onConfirm={confirm} onClose={() => setAsking(null)}
      />
    </>
  );
}
