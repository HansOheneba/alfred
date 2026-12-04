import { notFound } from "next/navigation";
import { Suspense } from "react";

import { OnboardingFlow, type Screen } from "@/app/onboarding/onboarding-flow";
import "@/app/onboarding/onboarding.css";
import { nearbyCurrencies } from "@/lib/finance/nearby-currencies";
import type { PhoneBrowser } from "@/lib/web/home-screen";

const SCREENS: Screen[] = ["welcome", "checkins", "reminders", "home", "first"];
const BROWSERS: PhoneBrowser[] = ["ios-safari", "ios-chrome", "ios-edge", "ios-firefox", "ios-other", "ios-in-app", "android-chrome", "android-samsung", "android-firefox", "android-edge", "android-opera", "android-other", "android-in-app"];

/** The onboarding flow with a made-up person, for checking it without signing in. ?screen= opens a later screen; ?currency= sizes the first spend; ?browser= shows the home screen steps for that phone browser; ?country= offers that country's currencies first. Never in a production build. */
export default function OnboardingStudy({ searchParams }: { searchParams: Promise<{ screen?: string; currency?: string; browser?: string; country?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ screen?: string; currency?: string; browser?: string; country?: string }> }) {
  const { screen, currency, browser, country } = await searchParams;
  return <OnboardingFlow ownerId="preview" name="Ama" currency={/^[A-Z]{3}$/.test(currency ?? "") ? currency! : "GHS"} start={SCREENS.find((item) => item === screen)} browser={BROWSERS.find((item) => item === browser)} nearby={nearbyCurrencies(country)} />;
}
