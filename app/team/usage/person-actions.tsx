"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import type { ActionResult } from "../actions";
import { Confirm } from "../confirm";

type Ask = "suspend" | "unsuspend" | "delete";
type Run = () => Promise<ActionResult>;

/** One person's account: their email, Suspended when it is, and Suspend (or Turn back on) and Delete, each asked once. */
export function PersonAccount({ email, suspended, suspend, unsuspend, remove, everyoneHref }: {
  email: string;
  suspended: boolean;
  suspend: Run;
  unsuspend: Run;
  remove: Run;
  /** Where to go once the account is deleted, since this person is gone. */
  everyoneHref: string;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState<Ask | null>(null);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const ask = (which: Ask) => () => { setError(null); setAsking(which); };
  const confirm = () => start(async () => {
    const result = await (asking === "delete" ? remove() : asking === "suspend" ? suspend() : unsuspend());
    if (!result.ok) return setError(result.text);
    if (asking === "delete") router.push(everyoneHref);
    else setAsking(null);
  });
  const question: Record<Ask, { title: string; confirm: string }> = {
    suspend: { title: `Suspend the account for ${email}? They’ll be signed out and can’t sign back in.`, confirm: "Suspend" },
    unsuspend: { title: `Turn the account for ${email} back on?`, confirm: "Turn back on" },
    delete: { title: `Delete the account for ${email}? It can’t be undone.`, confirm: "Delete for good" },
  };
  return (
    <section className="team-card team-row team-account" aria-label="Account">
      <div>
        <strong>{email}</strong>
        {suspended ? <span className="team-badge team-badge--over">Suspended</span> : null}
      </div>
      <div className="team-row-actions">
        {suspended
          ? <button type="button" className={buttonClassName({ variant: "secondary" })} onClick={ask("unsuspend")}>Turn back on</button>
          : <button type="button" className={buttonClassName({ variant: "secondary" })} onClick={ask("suspend")}>Suspend</button>}
        <button type="button" className={buttonClassName({ variant: "danger" })} onClick={ask("delete")}>Delete</button>
      </div>
      <Confirm
        open={asking !== null} busy={busy} error={error}
        title={asking ? question[asking].title : ""} confirm={asking ? question[asking].confirm : ""}
        onConfirm={confirm} onClose={() => setAsking(null)}
      />
    </section>
  );
}
