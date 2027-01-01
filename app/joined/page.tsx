import type { Metadata } from "next";

import { JoinAnswer } from "./answer";

export const metadata: Metadata = { title: "Alfred · Join the waitlist", robots: { index: false, follow: false } };

export default function JoinedPage() {
  return <JoinAnswer problem={null} />;
}
