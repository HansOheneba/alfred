import { notFound } from "next/navigation";
import { Suspense } from "react";

import { OnboardingFlow, type Screen } from "@/app/onboarding/onboarding-flow";
import "@/app/onboarding/onboarding.css";
import { nearbyCurrencies } from "@/lib/finance/nearby-currencies";
import type { PhoneBrowser } from "@/lib/web/home-screen";
import type { TextsPhase } from "@/app/onboarding/balance-texts";
import type { FirstText } from "@/lib/bank/first-text";

const SCREENS: Screen[] = ["welcome", "checkins", "reminders", "texts", "home", "first"];
const STEPS: TextsPhase[] = ["intro", "shortcut", "automation", "waiting", "connected"];
/** Made-up first texts for the last balance texts screen: a logged payment, or a test text that logged nothing. */
const FIRST: Record<"live" | "test", FirstText> = {
  live: { mode: "live", direction: "out", amount: "45.00", currency: "GHS", payee: "Kofi Chop Bar", category: "Eating out", transactionId: null },
  test: { mode: "test", direction: "in", amount: "1.00", currency: "GHS", payee: "Alfred Test" },
};
const BROWSERS: PhoneBrowser[] = ["ios-safari", "ios-chrome", "ios-edge", "ios-firefox", "ios-other", "ios-in-app", "android-chrome", "android-samsung", "android-firefox", "android-edge", "android-opera", "android-other", "android-in-app"];

/** The onboarding flow with a made-up person, for checking it without signing in. ?screen= opens a later screen; ?currency= sizes the first spend; ?browser= shows the home screen steps for that phone browser; ?country= offers that country's currencies first; ?device=iphone adds the balance texts step, ?step= opens one of its screens and ?mode=test shows Test received. Never in a production build. */
export default function OnboardingStudy({ searchParams }: { searchParams: Promise<{ screen?: string; currency?: string; browser?: string; country?: string; device?: string; step?: string; mode?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ screen?: string; currency?: string; browser?: string; country?: string; device?: string; step?: string; mode?: string }> }) {
  const { screen, currency, browser, country, device, step, mode } = await searchParams;
  return (
    <OnboardingFlow
      ownerId="preview"
      name="Ama"
      currency={/^[A-Z]{3}$/.test(currency ?? "") ? currency! : "GHS"}
      start={SCREENS.find((item) => item === screen)}
      browser={BROWSERS.find((item) => item === browser)}
      nearby={nearbyCurrencies(country)}
      balanceTexts={device === "iphone"}
      textsStart={STEPS.find((item) => item === step)}
      textsFirst={FIRST[mode === "test" ? "test" : "live"]}
    />
  );
}
