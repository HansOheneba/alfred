"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";
import { Icon } from "@/app/onboarding/parts";
import type { ActionResult } from "../actions";
import { Confirm } from "../confirm";

type EmailAction = (email: string) => Promise<ActionResult>;
export type WaitlistActionSet = { letIn: EmailAction; sendAgain: EmailAction; remind: EmailAction; takeBack: EmailAction; decline: EmailAction };

/**
 * Decline and Let in for someone waiting. For someone invited without an account: Remind, with
 * Send again, Take back and Decline in the overflow menu. The actions come bound to the database the page shows.
 */
export function WaitlistActions({ email, state, actions }: { email: string; state: "waiting" | "invited"; actions: WaitlistActionSet }) {
  const { letIn, sendAgain, remind, takeBack, decline } = actions;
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
          {button("remind", "Remind", "soft", remind)}
          <MoreMenu busy={busy} items={[
            { label: "Send again", onSelect: run("send-again", sendAgain) },
            { label: "Take back", onSelect: run("take-back", takeBack) },
            { label: "Decline", onSelect: run("decline", decline) },
          ]} />
        </>
      )}
    </div>
  );
}

/** A joined person's menu: Delete account, asked once first. */
export function JoinedActions({ email, deleteAccount }: { email: string; deleteAccount: EmailAction }) {
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const confirm = () => start(async () => {
    const result = await deleteAccount(email);
    if (result.ok) setAsking(false);
    else setError(result.text);
  });
  return (
    <div className="team-row-actions">
      <MoreMenu busy={busy} items={[{ label: "Delete account", onSelect: () => { setError(null); setAsking(true); } }]} />
      <Confirm
        open={asking} busy={busy} error={error}
        title={`Delete the account for ${email}? It can’t be undone.`}
        confirm="Delete for good"
        onConfirm={confirm} onClose={() => setAsking(false)}
      />
    </div>
  );
}

/** The "⋯" button and its short menu; closes on a pick, a click outside, or Escape. */
function MoreMenu({ busy, items }: { busy: boolean; items: { label: string; onSelect: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return (
    <div className="team-more" ref={root}>
      <button type="button" className={buttonClassName({ variant: "secondary" })} aria-label="More" aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>
        <Icon name="dots-three" />
      </button>
      {open ? (
        <div className="team-moreMenu" role="menu">
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" onClick={() => { setOpen(false); item.onSelect(); }}>{item.label}</button>
          ))}
        </div>
      ) : null}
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
