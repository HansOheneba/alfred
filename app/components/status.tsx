import type { ReactNode } from "react";

export function Spinner({ className = "size-4" }: { className?: string }) {
  return <span className={`alfred-spin inline-block rounded-full border-2 border-current border-r-transparent ${className}`} aria-hidden="true" />;
}

/**
 * A button's label while its work runs: the label keeps its place (so the button never changes width)
 * and stays the accessible name, hidden under a spinner. The button itself sets `disabled` and `aria-busy`.
 */
export function BusyLabel({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <span className="alfred-busyLabel" data-busy={busy || undefined}>
      <span className="alfred-busyLabel-text">{children}</span>
      {busy ? <Spinner className="alfred-busyLabel-spin" /> : null}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`alfred-pulse rounded-lg bg-surface-2 ${className}`} aria-hidden="true" />;
}
