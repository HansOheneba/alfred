import type { Metadata } from "next";

import { openSignUpOn } from "@/lib/auth/open-sign-up";

import { BetaSite } from "./site";

const open = openSignUpOn();

export const metadata: Metadata = {
  title: open ? "Alfred · See where your money goes" : "Alfred · Join the waitlist",
  description: `Text Alfred what you spent and see where your money went, in your own currency. No bank login.${open ? "" : " Join the waitlist."}`,
};

export default function BetaPage() {
  return <BetaSite member={false} />;
}
