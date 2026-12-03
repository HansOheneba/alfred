"use client";

import { useEffect, useRef } from "react";

import { buttonClassName } from "@/app/components/button-styles";
import { Spinner } from "@/app/components/status";

/**
 * Asks once before a change to many people: a centred card on a computer, a sheet from the
 * bottom on a phone (Figma "Let everyone in" and "Decline everyone sheet").
 */
export function Confirm({ open, title, confirm, busy, error, onConfirm, onClose }: {
  open: boolean;
  title: string;
  confirm: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  return (
    <dialog ref={dialog} className="team-confirm" aria-labelledby="team-confirm-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="team-confirmBody">
        <span className="team-grabber" aria-hidden="true" />
        <h2 id="team-confirm-title">{title}</h2>
        {error ? <p className="team-error" role="alert">{error}</p> : null}
        <div className="team-confirmActions">
          <button type="button" className={buttonClassName({ variant: "secondary" })} disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className={buttonClassName({ variant: "primary" })} disabled={busy} aria-busy={busy} onClick={onConfirm}>
            {busy ? <Spinner className="size-4" /> : confirm}
          </button>
        </div>
      </div>
    </dialog>
  );
}

