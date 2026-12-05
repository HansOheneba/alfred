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
import { loadNewsEmails } from "@/lib/email/news";
import { loadMilestonesOn } from "@/lib/milestones/store";
import { HOME_COOKIE, readHome } from "@/lib/web/home";

export default function SettingsPage({ searchParams }: { searchParams: Promise<{ open?: string | string[] }> }) {
  if (!publicAuthConfigured()) return <MissingAuthConfig />;
  return (
    <Suspense fallback={<AppShell current="settings" name=""><SettingsSkeleton /></AppShell>}>
      <SettingsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SettingsContent({ searchParams }: { searchParams: Promise<{ open?: string | string[] }> }) {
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
  const [strength, budgetAlerts, newsEmails, milestones, cookieStore, { open }] = await Promise.all([
    loadReminderStrength(database, account.userId).catch(() => "gentle" as const),
    loadBudgetAlerts(database, account.userId).catch(() => true),
    loadNewsEmails(database, account.userId).catch(() => true),
    loadMilestonesOn(database, account.userId).catch(() => true),
    cookies(),
    searchParams,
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
        newsEmails={newsEmails}
        milestones={milestones}
        home={readHome(cookieStore.get(HOME_COOKIE)?.value)}
        // "Different time" on a check-in opens Reminders straight away.
        start={open === "notifications" ? "notifications" : undefined}
      />
    </AppShell>
  );
}
