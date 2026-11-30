"use client";

import { useEffect, type ReactNode } from "react";

import "./form-kit.css";

/** A bottom sheet on phones, a centred card on wider screens. Escape or a tap outside closes it. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(event) => event.stopPropagation()}>
        <span className="grab" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

/** A full-screen page over the current tab, for payments and forms. A screen that shows it as a side panel or dialog on web passes onClose, so a click beside it closes it. */
export function Page({ label, children, className, onClose }: { label: string; children: ReactNode; className?: string; onClose?: () => void }) {
  return (
    <div className={className ? `page ${className}` : "page"} role="dialog" aria-modal="true" aria-label={label} onClick={onClose ? (event) => { if (event.target === event.currentTarget) onClose(); } : undefined}>
      <div className="page-inner">{children}</div>
    </div>
  );
}
