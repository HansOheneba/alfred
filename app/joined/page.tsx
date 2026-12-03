import type { Metadata } from "next";

import { JoinAnswer } from "./answer";

export const metadata: Metadata = { title: "Alfred · Join the beta", robots: { index: false, follow: false } };

/** The joined page: you're on the list. Plain HTML, so it shows even when no script runs. */
export default function JoinedPage() {
  return <JoinAnswer problem={null} />;
}
