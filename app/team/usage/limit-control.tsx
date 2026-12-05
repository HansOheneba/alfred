"use client";

import { useState, useTransition } from "react";

import { BusyLabel } from "@/app/components/status";
import type { ActionResult } from "../actions";

/** "$1.84 of $20 this month", with Change limit to set a new monthly limit. */
export function LimitControl({ spent, limit, save }: { spent: string; limit: number; save: (usd: number) => Promise<ActionResult> }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(limit));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const shown = Number.isInteger(limit) ? String(limit) : limit.toFixed(2);
  if (!editing) {
    return (
      <div>
        <span>{spent} of ${shown} this month</span>
        <button type="button" className="team-link" onClick={() => { setValue(shown); setError(null); setEditing(true); }}>Change limit</button>
      </div>
    );
  }
  return (
    <div>
      <form id="team-limit" onSubmit={(event) => {
        event.preventDefault();
        const usd = Number(value);
        if (!Number.isFinite(usd) || usd < 0) { setError("Enter an amount in dollars."); return; }
        start(async () => {
          const result = await save(usd);
          if (result.ok) setEditing(false);
          else if (result.text === "That’s already the limit.") setEditing(false);
          else setError(result.text);
        });
      }} onKeyDown={(event) => { if (event.key === "Escape") setEditing(false); }}>
        <span>{spent} of $</span>
        <input autoFocus inputMode="decimal" aria-label="Monthly limit in dollars" value={value} onChange={(event) => setValue(event.target.value)} />
        <span>this month</span>
      </form>
      {error ? <span className="team-error" role="alert">{error}</span> : null}
      <button type="submit" form="team-limit" className="team-link" disabled={busy} aria-busy={busy}><BusyLabel busy={busy}>Save</BusyLabel></button>
    </div>
  );
}
