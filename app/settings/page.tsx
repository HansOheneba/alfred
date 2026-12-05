import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { SettingsSkeleton } from "@/app/components/tab-skeletons";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { SettingsScreen } from "@/app/settings/settings-screen";
import { loadAccountSettings } from "@/lib/accounts/settings-store";
import { loadAutomatedLogging } from "@/lib/bank/automated-logging-store";
import { bankTextsOn } from "@/lib/bank/switch";
import { showsBalanceTexts } from "@/lib/onboarding/balance-texts";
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
  const [strength, budgetAlerts, newsEmails, milestones, cookieStore, { open }, automatedLogging] = await Promise.all([
    loadReminderStrength(database, account.userId).catch(() => "gentle" as const),
    loadBudgetAlerts(database, account.userId).catch(() => true),
    loadNewsEmails(database, account.userId).catch(() => true),
    loadMilestonesOn(database, account.userId).catch(() => true),
    cookies(),
    searchParams,
    // Automated logging is an iPhone Shortcut, so only an iPhone gets the row; it still opens if the check fails.
    headers().then(async (request) => {
      if (!showsBalanceTexts(request.get("user-agent"), bankTextsOn())) return null;
      return loadAutomatedLogging(database, account.userId).catch(() => ({ status: "not_set_up" as const }));
    }),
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
        automatedLogging={automatedLogging}
        // "Different time" on a check-in opens Reminders straight away; leaving Automated logging setup comes back to it.
        start={open === "notifications" ? "notifications" : open === "automated-logging" && automatedLogging ? "automated-logging" : undefined}
      />
    </AppShell>
  );
}
