import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { FixedCategoryCatalog } from "@/app/components/category-catalog";
import { SettingsScreen } from "@/app/settings/settings-screen";
import type { AutomatedLogging } from "@/lib/bank/automated-logging";

const SCREENS = ["profile", "email", "password", "currency", "categories", "notifications", "start-screen", "appearance", "account", "delete", "close-account", "automated-logging", "unlink", "turn-off"] as const;
const OWN = ["QA stuff", "QA newcat"].map((name, index) => ({ categoryId: `preview-${index}`, userId: "preview", name, type: "expense" as const, createdAt: "2026-12-01T12:00:00.000Z", rowNumber: index + 1 }));

const LOGGING: Record<string, AutomatedLogging> = {
  on: { status: "on", lastText: todayAt(10, 56) },
  linked: { status: "on", lastText: null },
  unlinked: { status: "not_linked", lastText: new Date(Date.parse(todayAt(8, 14)) - 4 * 86_400_000).toISOString() },
  off: { status: "not_set_up" },
};

function todayAt(hours: number, minutes: number): string {
  const at = new Date();
  at.setUTCHours(hours, minutes, 0, 0);
  return at.toISOString();
}

export default function SettingsStudy({ searchParams }: { searchParams: Promise<{ screen?: string; name?: string; device?: string; logging?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><Study searchParams={searchParams} /></Suspense>;
}

async function Study({ searchParams }: { searchParams: Promise<{ screen?: string; name?: string; device?: string; logging?: string }> }) {
  const { screen, name, device, logging } = await searchParams;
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
        home="overview"
        start={start}
        previewDevice={device === "on" ? true : device === "off" ? false : undefined}
        automatedLogging={LOGGING[logging ?? ""] ?? null}
      />
      </FixedCategoryCatalog>
    </AppShell>
  );
}
