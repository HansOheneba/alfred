"use client";

import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

import { Spinner } from "./status";

/** Inside a Link: its icon, or a spinner in the icon's place while the page it opens loads. */
export function LinkPendingIcon({ className, children }: { className: string; children: ReactNode }) {
  const { pending } = useLinkStatus();
  return pending ? <Spinner className={className} /> : children;
}
