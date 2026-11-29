import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { SettingsScreen } from "@/app/settings/settings-screen";

const SCREENS = ["profile", "email", "password", "currency", "reminders", "open-to", "appearance"] as const;

/** Settings with the design's made-up person, for checking it without signing in. Never in a production build. */
export default function SettingsStudy({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  const screen = (await searchParams).screen;
  const start = SCREENS.find((item) => item === screen);
  return (
    <AppShell current="settings" name="Ama">
      <SettingsScreen
        initial={{
          preferredName: "Ama Mensah", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise", financialGoals: "",
          telegramUserId: "", telegramLocked: false, morningEnabled: true, commuteEnabled: true, eveningEnabled: true,
          morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00",
        }}
        email="ama.mensah@example.com"
        hasPassword={false}
        strength="wont_let_go"
        home="overview"
        start={start}
      />
    </AppShell>
  );
}
