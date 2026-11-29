import { notFound } from "next/navigation";

import { OnboardingFlow } from "@/app/onboarding/onboarding-flow";
import "@/app/onboarding/onboarding.css";

/** The onboarding flow with a made-up person, for checking it without signing in. Never in a production build. */
export default function OnboardingStudy() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <OnboardingFlow ownerId="preview" name="Ama" currency="GHS" />;
}
