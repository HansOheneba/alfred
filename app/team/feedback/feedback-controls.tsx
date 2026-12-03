"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useRef, useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";
import { FEEDBACK_STATUSES, STATUS_LABEL, type FeedbackStatus } from "@/lib/backoffice/feedback";
import type { ActionResult } from "../actions";

/**
 * New, Seen or Done. The change shows at once and settles when the server answers; the item
 * then opens in its new list, so it doesn't vanish from under the person reading it.
 */
export function StatusSwitch({ status, change, hrefs }: {
  status: FeedbackStatus;
  change: (status: FeedbackStatus) => Promise<ActionResult>;
  hrefs: Record<FeedbackStatus, string>;
}) {
  const router = useRouter();
  const [shown, setShown] = useOptimistic(status);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="team-statusSwitch">
      {error ? <p className="team-error" role="alert">{error}</p> : null}
      <div className="team-switch" role="group" aria-label="Status" aria-busy={busy}>
        {FEEDBACK_STATUSES.map((option) => (
          <button key={option} type="button" aria-pressed={shown === option} disabled={shown === option}
            onClick={() => start(async () => {
              setError(null);
              setShown(option);
              const result = await change(option);
              if (result.ok) router.replace(hrefs[option], { scroll: false });
              else setError(result.text);
            })}>
            {STATUS_LABEL[option]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AddNote({ add }: { add: (body: string) => Promise<ActionResult> }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  return (
    <form className="team-addNote" aria-busy={busy} onSubmit={(event) => {
      event.preventDefault();
      const body = input.current?.value.trim() ?? "";
      if (!body) return;
      setError(null);
      start(async () => {
        const result = await add(body);
        if (result.ok && input.current) input.current.value = "";
        else if (!result.ok) setError(result.text);
      });
    }}>
      <input ref={input} name="note" placeholder="Add a note" aria-label="Add a note" maxLength={2000} autoComplete="off" />
      <button type="submit" className={buttonClassName({ variant: "primary" })} disabled={busy} aria-busy={busy}>
        {busy ? <Spinner className="size-4" /> : "Add"}
      </button>
      {error ? <p className="team-error" role="alert">{error}</p> : null}
    </form>
  );
}
