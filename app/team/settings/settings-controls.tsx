"use client";

import { useRef, useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";
import { TEAM_THEMES, type TeamTheme } from "@/lib/backoffice/theme";
import type { ActionResult } from "../actions";
import { chooseTeamTheme, useTeamTheme } from "../team-root";

/** An email and Send invite: lets them in at once and sends the invite email. */
export function InviteSomeone({ invite }: { invite: (email: string) => Promise<ActionResult> }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  return (
    <form className="team-card team-invite" aria-busy={busy} onSubmit={(event) => {
      event.preventDefault();
      const email = input.current?.value.trim() ?? "";
      if (!email) return;
      setError(null);
      setSent(null);
      start(async () => {
        const result = await invite(email);
        if (!result.ok) return setError(result.text);
        if (input.current) input.current.value = "";
        setSent(result.text ?? null);
      });
    }}>
      <input ref={input} type="email" name="email" placeholder="name@example.com" aria-label="Email" autoComplete="off" onInput={() => setSent(null)} maxLength={320} required />
      <button type="submit" className={buttonClassName({ variant: "primary" })} disabled={busy} aria-busy={busy}>
        {busy ? <Spinner className="size-4" /> : "Send invite"}
      </button>
      {error ? <p className="team-error" role="alert">{error}</p> : null}
      <p className="team-sent" role="status">{sent}</p>
    </form>
  );
}

const THEME_LABEL: Record<TeamTheme, string> = { light: "Light", dark: "Dark", system: "System" };

/** Light, Dark or System for the back office only. */
export function ThemeSwitch({ saved }: { saved: TeamTheme }) {
  const theme = useTeamTheme(saved);
  return (
    <div className="team-switch team-themeSwitch" role="group" aria-label="Theme">
      {TEAM_THEMES.map((option) => (
        <button key={option} type="button" aria-pressed={theme === option} onClick={() => chooseTeamTheme(option)}>{THEME_LABEL[option]}</button>
      ))}
    </div>
  );
}
