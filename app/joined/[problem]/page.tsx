import type { Metadata } from "next";

import { JoinAnswer, PROBLEMS } from "../answer";

export const metadata: Metadata = { title: "Alfred · Join the waitlist", robots: { index: false, follow: false } };

export function generateStaticParams() {
  return Object.keys(PROBLEMS).map((problem) => ({ problem }));
}

export default async function JoinProblemPage({ params }: { params: Promise<{ problem: string }> }) {
  return <JoinAnswer problem={(await params).problem} />;
}
