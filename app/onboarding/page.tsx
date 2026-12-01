import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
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
  if (status.onboarded) redirect("/dashboard");
  return <OnboardingFlow ownerId={account.userId} name={account.profile.preferredName.trim() || account.googleFirstName || ""} currency={account.profile.currency} />;
}
