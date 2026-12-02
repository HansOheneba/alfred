import type { Metadata } from "next";

import { BetaSite } from "../site";

export const metadata: Metadata = {
  title: "Alfred",
  description: "Text Alfred what you spent and see where your money went, in your own currency.",
};

/** The website for someone already signed in: Open Alfred instead of the waitlist. */
export default function MemberPage() {
  return <BetaSite member />;
}
