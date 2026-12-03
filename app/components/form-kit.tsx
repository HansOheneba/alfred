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

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const onTop = (dialog: HTMLElement | null) => {
  const open = document.querySelectorAll('[aria-modal="true"]');
  return !!dialog && open[open.length - 1] === dialog;
};

/** Keys go to the dialog on top, not the page behind it: it takes focus when it opens, Tab stays inside, and focus goes back where it was when it closes. */
function useFocusInside(dialog: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const stops = () => [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.getClientRects().length > 0);
    const bringIn = () => { if (!node.contains(document.activeElement)) (stops()[0] ?? node).focus({ preventScroll: true }); };
    bringIn();
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !onTop(node)) return;
      const list = stops();
      if (!list.length) { event.preventDefault(); node.focus(); return; }
      const first = list[0], last = list[list.length - 1];
      const at = document.activeElement;
      if (event.shiftKey ? at === first || !node.contains(at) : at === last || !node.contains(at)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    // Moved after the focus change settles: the browser ignores focus() called while focus is still moving.
    const focusIn = (event: FocusEvent) => { if (onTop(node) && event.target instanceof Node && !node.contains(event.target)) setTimeout(() => { if (onTop(node)) bringIn(); }); };
    document.addEventListener("keydown", key);
    document.addEventListener("focusin", focusIn);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("focusin", focusIn);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [dialog]);
}

export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDivElement>(null);
  useEscape(dialog, onClose);
  useFocusInside(dialog);
  return (
    <div className="scrim" onClick={onClose}>
      <div ref={dialog} className="sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={(event) => event.stopPropagation()}>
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
  useFocusInside(dialog);
  return (
    <div ref={dialog} className={className ? `page ${className}` : "page"} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={onClose ? (event) => { if (event.target === event.currentTarget) onClose(); } : undefined}>
      <div className="page-inner">{children}</div>
    </div>
  );
}
