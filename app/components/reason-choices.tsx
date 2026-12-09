"use client";

import { useState } from "react";

import { Sheet } from "@/app/components/form-kit";
import { announceLedgerChange } from "@/app/components/ledger-events";
import { BusyLabel } from "@/app/components/status";
import { reasonChoices } from "@/lib/bank/reason-choices";

/** The text a Chat card stands for, or the entry an Activity row was logged as. */
export type ReasonTarget = { bankMessageId: string } | { transactionId: string };
export type ReasonChoicesProps = { target: ReasonTarget; direction: "in" | "out"; current: string | null; onChanged: () => void };

/**
 * What a payment logged from a text was, as chips with the current one picked.
 * A tap changes it once and never remembers the payee.
 */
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
        {reasonChoices(direction).map((choice) => (
          <button key={choice} type="button" aria-pressed={choice === current} disabled={Boolean(busy)} aria-busy={busy === choice} onClick={() => void choose(choice)}>
            <BusyLabel busy={busy === choice}>{choice}</BusyLabel>
          </button>
        ))}
      </div>
      {error ? <p className="problem" role="alert">{error}</p> : null}
    </div>
  );
}

/** "What was this?" over Chat, for a logged card. */
export function ReasonSheet({ onClose, ...props }: Omit<ReasonChoicesProps, "onChanged"> & { onClose: () => void; onChanged: () => void }) {
  return (
    <div className="alfred-reason">
      <Sheet label="What was this?" onClose={onClose}>
        <div className="sheet-title"><h2>What was this?</h2></div>
        <ReasonChoices {...props} />
      </Sheet>
    </div>
  );
}
