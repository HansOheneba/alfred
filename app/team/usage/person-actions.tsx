"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import type { ActionResult } from "../actions";
import { Confirm } from "../confirm";

/** One person's account: their email and Delete, asked once. */
export function PersonAccount({ email, remove, everyoneHref }: {
  email: string;
  remove: () => Promise<ActionResult>;
  /** Where to go once the account is deleted, since this person is gone. */
  everyoneHref: string;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const confirm = () => start(async () => {
    const result = await remove();
    if (result.ok) router.push(everyoneHref);
    else setError(result.text);
  });
  return (
    <section className="team-card team-row" aria-label="Account">
      <div><strong>{email}</strong></div>
      <div className="team-row-actions">
        <button type="button" className={buttonClassName({ variant: "danger" })} onClick={() => { setError(null); setAsking(true); }}>Delete</button>
      </div>
      <Confirm
        open={asking} busy={busy} error={error}
        title={`Delete the account for ${email}? It can’t be undone.`} confirm="Delete for good"
        onConfirm={confirm} onClose={() => setAsking(false)}
      />
    </section>
  );
}
