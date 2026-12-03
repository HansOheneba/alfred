import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Team · Alfred", robots: { index: false, follow: false } };

export default function TeamLayout({ children }: { children: ReactNode }) {
  return children;
}
