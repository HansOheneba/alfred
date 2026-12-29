"use client";

import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

import { Spinner } from "./status";

export function LinkPendingIcon({ className, children }: { className: string; children: ReactNode }) {
  const { pending } = useLinkStatus();
  return pending ? <Spinner className={className} /> : children;
}
