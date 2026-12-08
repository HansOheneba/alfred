import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { bankTextsOn } from "@/lib/bank/switch";
import { shortcutsGuideFor, showsBalanceTexts } from "@/lib/onboarding/balance-texts";
import { SETUP_IN_CHAT_COOKIE } from "@/lib/onboarding/chat-setup";
import { BalanceTextsOnly } from "../balance-texts";
import "../onboarding.css";

export const metadata: Metadata = { title: "Automated logging" };

type Search = { searchParams: Promise<{ linked?: string | string[]; start?: string | string[] }> };

/** The balance texts step on its own, for people who skipped it in onboarding or finished onboarding before it existed. */
export default function BalanceTextsPage({ searchParams }: Search) {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  // The account and the device are request data, so they load inside Suspense.
  return (
    <Suspense fallback={<main className="min-h-dvh" aria-busy="true" />}>
      <SignedInBalanceTexts searchParams={searchParams} />
    </Suspense>
  );
}

async function SignedInBalanceTexts({ searchParams }: Search) {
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
  // The shortcut comes back here with ?linked=1 once it has saved the key; Set it up on Home opens Step 1 with ?start=copy.
  const { linked, start } = await searchParams;
  // Linking from the walkthrough in Chat: Chat moves on by itself once it hears from the shortcut.
  if (linked === "1" && (await cookies()).has(SETUP_IN_CHAT_COOKIE)) redirect("/chat");
  return <BalanceTextsOnly guide={shortcutsGuideFor(userAgent)} start={linked === "1" ? "linking" : start === "copy" || start === "add" ? "copy" : "intro"} />;
}
