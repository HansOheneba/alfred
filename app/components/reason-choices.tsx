"use client";

import { useState } from "react";

import { announceLedgerChange } from "@/app/components/ledger-events";
import { BusyLabel } from "@/app/components/status";
import { shownChoices } from "@/lib/bank/reason-choices";

export type ReasonTarget = { bankMessageId: string } | { transactionId: string };
export type ReasonChoicesProps = { target: ReasonTarget; direction: "in" | "out"; current: string | null; onChanged: () => void };

export function ReasonChoices({ target, direction, current, onChanged }: ReasonChoicesProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const choose = async (choice: string) => {
    if (busy || choice === current) return;
    setBusy(choice);
    setError("");
    const response = await fetch("/api/bank/reason", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...target, choice }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    setBusy(null);
    if (response?.ok && body?.ok) { announceLedgerChange(); onChanged(); }
    else setError(body?.text || "That payment couldn’t be changed.");
  };
  return (
    <div className="alfred-reason-choices">
      <div className="pick" role="group" aria-label="What was this?">
        {shownChoices(direction, current).map((choice) => (
          <button key={choice} type="button" aria-pressed={choice === current} disabled={Boolean(busy)} aria-busy={busy === choice} onClick={() => void choose(choice)}>
            <BusyLabel busy={busy === choice}>{choice}</BusyLabel>
          </button>
        ))}
      </div>
      {error ? <p className="problem" role="alert">{error}</p> : null}
    </div>
  );
}
