import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { bankTextsOn } from "@/lib/bank/switch";
import { shortcutsGuideFor, showsBalanceTexts } from "@/lib/onboarding/balance-texts";
import { BalanceTextsOnly } from "../balance-texts";
import "../onboarding.css";

export const metadata: Metadata = { title: "Automated logging" };

/** The balance texts step on its own, for people who skipped it in onboarding or finished onboarding before it existed. */
export default function BalanceTextsPage() {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  // The account and the device are request data, so they load inside Suspense.
  return (
    <Suspense fallback={<main className="min-h-dvh" aria-busy="true" />}>
      <SignedInBalanceTexts />
    </Suspense>
  );
}

async function SignedInBalanceTexts() {
  const account = await signedInAccount();
  if (account.kind === "signed-out") redirect("/");
  if (account.kind === "error") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center px-6">
        <p className="text-sm text-danger" role="alert">{account.message}</p>
      </main>
    );
  }
  const userAgent = (await headers()).get("user-agent");
  if (!showsBalanceTexts(userAgent, bankTextsOn())) redirect("/settings");
  return <BalanceTextsOnly guide={shortcutsGuideFor(userAgent)} />;
}
