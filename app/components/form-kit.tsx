"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";

import "./form-kit.css";

/** A bottom sheet on phones, a centred card on wider screens. Escape or a tap outside closes it. */
/** Escape closes the dialog on top, and only that one: a page opened over another closes first, and a menu inside that handles Escape itself keeps it. */
function useEscape(dialog: RefObject<HTMLElement | null>, onEscape: (() => void) | undefined) {
  useEffect(() => {
    if (!onEscape) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      const open = document.querySelectorAll('[aria-modal="true"]');
      if (open[open.length - 1] !== dialog.current) return;
      event.preventDefault();
      onEscape();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [dialog, onEscape]);
}

export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDivElement>(null);
  useEscape(dialog, onClose);
  return (
    <div className="scrim" onClick={onClose}>
      <div ref={dialog} className="sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(event) => event.stopPropagation()}>
        <span className="grab" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

/** A full-screen page over the current tab, for payments and forms. A screen that shows it as a side panel or dialog on web passes onClose, so a click beside it closes it.
 *  Escape does what onEscape says, or onClose when there is no onEscape. */
export function Page({ label, children, className, onClose, onEscape }: { label: string; children: ReactNode; className?: string; onClose?: () => void; onEscape?: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  useEscape(dialog, onEscape ?? onClose);
  return (
    <div ref={dialog} className={className ? `page ${className}` : "page"} role="dialog" aria-modal="true" aria-label={label} onClick={onClose ? (event) => { if (event.target === event.currentTarget) onClose(); } : undefined}>
      <div className="page-inner">{children}</div>
    </div>
  );
}
