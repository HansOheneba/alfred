import { notFound } from "next/navigation";
import { Suspense } from "react";

import { OnboardingFlow, type Screen } from "@/app/onboarding/onboarding-flow";
import "@/app/onboarding/onboarding.css";

const SCREENS: Screen[] = ["welcome", "checkins", "reminders", "first"];

/** The onboarding flow with a made-up person, for checking it without signing in. ?screen= opens a later screen; ?currency= sizes the first spend. Never in a production build. */
export default function OnboardingStudy({ searchParams }: { searchParams: Promise<{ screen?: string; currency?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ screen?: string; currency?: string }> }) {
  const { screen, currency } = await searchParams;
  return <OnboardingFlow ownerId="preview" name="Ama" currency={/^[A-Z]{3}$/.test(currency ?? "") ? currency! : "GHS"} start={SCREENS.find((item) => item === screen)} />;
}
