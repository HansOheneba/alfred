"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";
import type { FeedbackMark } from "@/lib/backoffice/feedback";
import type { ActionResult } from "../actions";

const MARK_LABEL: Record<FeedbackMark, string> = { seen: "Mark as seen", done: "Mark as fixed" };

/**
 * Mark as seen and Mark as fixed, whichever the item still has. After a mark the item opens in its
 * new list, so it doesn't vanish from under the person reading it.
 */
export function MarkButtons({ marks, mark, hrefs }: {
  marks: FeedbackMark[];
  mark: (to: FeedbackMark) => Promise<ActionResult>;
  hrefs: Record<FeedbackMark, string>;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [pressed, setPressed] = useState<FeedbackMark | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!marks.length) return null;
  return (
    <div className="team-marks">
      {marks.map((to) => (
        <button key={to} type="button" className={buttonClassName({ variant: to === "done" ? "primary" : "secondary" })} disabled={busy} aria-busy={busy && pressed === to}
          onClick={() => start(async () => {
            setPressed(to);
            setError(null);
            const result = await mark(to);
            if (result.ok) router.replace(hrefs[to], { scroll: false });
            else setError(result.text);
          })}>
          {busy && pressed === to ? <Spinner className="size-4" /> : MARK_LABEL[to]}
        </button>
      ))}
      {error ? <p className="team-error" role="alert">{error}</p> : null}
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
