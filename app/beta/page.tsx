import type { Metadata } from "next";

import { BetaSite } from "./site";

export const metadata: Metadata = {
  title: "Alfred · Join the beta",
  description: "Text Alfred what you spent and see where your money went, in your own currency. No bank login. Join the closed beta.",
};

export default function BetaPage() {
  return <BetaSite member={false} />;
}
