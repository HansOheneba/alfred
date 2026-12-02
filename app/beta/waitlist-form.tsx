"use client";

import { useId, useState, type FormEvent } from "react";

import { normaliseWaitlistEmail, WAITLIST_EMAIL_ERROR } from "@/lib/waitlist/join";
import { SiteIcon } from "./parts";

type State =
  | { kind: "empty" }
  | { kind: "sending" }
  | { kind: "error"; text: string }
  | { kind: "joined" | "already"; email: string };

/** The email field with "Join the beta". Shows the error, sending and done states from the design. */
export function WaitlistForm({ id }: { id?: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<State>({ kind: "empty" });
  const fieldId = useId();
  const errorId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.kind === "sending") return;
    const clean = normaliseWaitlistEmail(email);
    if (!clean) {
      setState({ kind: "error", text: WAITLIST_EMAIL_ERROR });
      return;
    }
    setState({ kind: "sending" });
    try {
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: clean }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; status?: string; text?: string } | null;
      if (response.ok && data?.ok && (data.status === "joined" || data.status === "already")) {
        setState({ kind: data.status, email: clean });
        return;
      }
      setState({ kind: "error", text: data?.text || "That didn’t go through. Try again in a minute." });
    } catch {
      setState({ kind: "error", text: "You look offline. Check your connection and try again." });
    }
  }

  if (state.kind === "joined" || state.kind === "already") {
    const joined = state.kind === "joined";
    return (
      <div id={id} className={`beta-done ${joined ? "is-joined" : "is-already"}`} role="status">
        <span className="beta-done-icon" aria-hidden="true">
          <svg viewBox="0 0 256 256" fill="currentColor"><path d="M205.66,85.66l-96,96a8,8,0,0,1-11.32,0l-40-40a8,8,0,0,1,11.32-11.32L104,164.69l90.34-90.35a8,8,0,0,1,11.32,11.32Z" /></svg>
        </span>
        <span className="beta-done-text">
          <strong>{joined ? "You’re on the list" : "You’re already on the list"}</strong>
          <span>
            {joined
              ? <>We’ll email <b>{state.email}</b> when your invite is ready.</>
              : <>Your spot is saved. We’ll email <b>{state.email}</b> when it’s your turn.</>}
          </span>
        </span>
      </div>
    );
  }

  const error = state.kind === "error" ? state.text : null;
  return (
    <form id={id} className="beta-form" onSubmit={submit} noValidate>
      <div className={`beta-field${error ? " has-error" : ""}`}>
        <label htmlFor={fieldId} className="sr-only">Email address</label>
        <input
          id={fieldId}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (state.kind === "error") setState({ kind: "empty" });
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        <button type="submit" className="beta-button" disabled={state.kind === "sending"}>
          {state.kind === "sending" ? "Joining…" : "Join the beta"}
        </button>
      </div>
      {error ? (
        <p id={errorId} className="beta-form-error" role="alert">
          <SiteIcon name="info" size={16} />
          {error}
        </p>
      ) : null}
    </form>
  );
}
