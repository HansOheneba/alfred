import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { SettingsSkeleton } from "@/app/components/tab-skeletons";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { SettingsScreen } from "@/app/settings/settings-screen";
import { loadAccountSettings } from "@/lib/accounts/settings-store";
import { loadReminderStrength } from "@/lib/reminders/strength-store";
import { loadBudgetAlerts } from "@/lib/reminders/budget-alerts";
import { HOME_COOKIE, readHome } from "@/lib/web/home";
import { telegramSettingsOn } from "@/lib/web/telegram-flag";

export default function SettingsPage() {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  return (
    <Suspense fallback={<AppShell current="settings" name=""><SettingsSkeleton /></AppShell>}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  const account = await signedInAccount();
  if (account.kind === "signed-out") redirect("/");
  if (account.kind === "error") {
    return (
      <AppShell current="settings" name="">
        <p className="mx-auto w-full max-w-xl px-4 py-8 text-sm text-danger" role="alert">{account.message}</p>
      </AppShell>
    );
  }
  const database = account.settings.supabase;
  let settings;
  try {
    settings = await loadAccountSettings(database, account.userId);
  } catch (error) {
    return (
      <AppShell current="settings" ownerId={account.userId} name={account.profile.preferredName.trim()}>
        <p className="mx-auto w-full max-w-xl px-4 py-8 text-sm text-danger" role="alert">{error instanceof Error ? error.message : "Settings could not be loaded."}</p>
      </AppShell>
    );
  }
  // These shouldn't stop Settings opening: they fall back to gentle and on.
  const [strength, budgetAlerts, cookieStore] = await Promise.all([
    loadReminderStrength(database, account.userId).catch(() => "gentle" as const),
    loadBudgetAlerts(database, account.userId).catch(() => true),
    cookies(),
  ]);
  return (
    <AppShell current="settings" ownerId={account.userId} name={account.profile.preferredName.trim()}>
      <SettingsScreen
        key={account.userId}
        initial={settings}
        email={account.email}
        hasPassword={account.hasPassword}
        strength={strength}
        budgetAlerts={budgetAlerts}
        home={readHome(cookieStore.get(HOME_COOKIE)?.value)}
        telegram={telegramSettingsOn()}
      />
    </AppShell>
  );
}
