import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { FixedCategoryCatalog } from "@/app/components/category-catalog";
import { SettingsScreen } from "@/app/settings/settings-screen";

const SCREENS = ["profile", "email", "password", "currency", "categories", "notifications", "start-screen", "appearance"] as const;
/** Two categories of their own, as Alfred makes them from chat. */
const OWN = ["QA stuff", "QA newcat"].map((name, index) => ({ categoryId: `preview-${index}`, userId: "preview", name, type: "expense" as const, createdAt: "2026-12-01T12:00:00.000Z", rowNumber: index + 1 }));

/** Settings with the design's made-up person, for checking it without signing in. Never in a production build. */
export default function SettingsStudy({ searchParams }: { searchParams: Promise<{ screen?: string; name?: string; device?: string; telegram?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ screen?: string; name?: string; device?: string; telegram?: string }> }) {
  const { screen, name, device, telegram } = await searchParams;
  const start = SCREENS.find((item) => item === screen);
  return (
    <AppShell current="settings" name="Ama">
      <FixedCategoryCatalog categories={OWN}>
      <SettingsScreen
        initial={{
          preferredName: name === "empty" ? "" : "Ama Mensah", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise", financialGoals: "",
          telegramUserId: "", telegramLocked: false, morningEnabled: true, commuteEnabled: true, eveningEnabled: true,
          morningTime: "08:00", commuteTime: "13:00", eveningTime: "19:00",
        }}
        email="ama.mensah@example.com"
        hasPassword={false}
        strength="wont_let_go"
        home="overview"
        start={start}
        telegram={telegram === "on"}
        previewDevice={device === "on" ? true : device === "off" ? false : undefined}
      />
      </FixedCategoryCatalog>
    </AppShell>
  );
}
