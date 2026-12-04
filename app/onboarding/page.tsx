import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { bankTextsOn } from "@/lib/bank/switch";
import { nearbyCurrencies } from "@/lib/finance/nearby-currencies";
import { shortcutsGuideFor, showsBalanceTexts } from "@/lib/onboarding/balance-texts";
import { loadOnboardingStatus } from "@/lib/onboarding/store";
import { OnboardingFlow } from "./onboarding-flow";
import "./onboarding.css";

export const metadata: Metadata = { title: "Welcome to Alfred" };

export default function OnboardingPage() {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  // The signed-in account is request data, so it loads inside Suspense and the page shell still prerenders.
  return (
    <Suspense fallback={<main className="min-h-dvh" aria-busy="true" />}>
      <SignedInOnboarding />
    </Suspense>
  );
}

async function SignedInOnboarding() {
  const account = await signedInAccount({ onboarding: true });
  if (account.kind === "signed-out") redirect("/");
  if (account.kind === "error") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center px-6">
        <p className="text-sm text-danger" role="alert">{account.message}</p>
      </main>
    );
  }
  const status = await loadOnboardingStatus(account.settings.supabase, account.userId);
  if (status.onboarded) redirect("/chat");
  // Vercel names the country the connection comes from; elsewhere (local, other hosts) there's none and the defaults show.
  const requestHeaders = await headers();
  const nearby = nearbyCurrencies(requestHeaders.get("x-vercel-ip-country"));
  const userAgent = requestHeaders.get("user-agent");
  const textsGuide = showsBalanceTexts(userAgent, bankTextsOn()) ? shortcutsGuideFor(userAgent) : undefined;
  return <OnboardingFlow ownerId={account.userId} name={account.profile.preferredName.trim() || account.googleFirstName || ""} currency={account.profile.currency} nearby={nearby} textsGuide={textsGuide} />;
}
