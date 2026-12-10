import type { Metadata } from "next";

import { BetaSite } from "../site";

export const metadata: Metadata = {
  title: "Alfred",
  description: "Text Alfred what you spent and see where your money went, in your own currency.",
};

export default function MemberPage() {
  return <BetaSite member />;
}
