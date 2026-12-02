import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { AppShell } from "@/app/components/app-shell";
import { SettingsSkeleton } from "@/app/components/tab-skeletons";
import { MissingAuthConfig, publicAuthConfigured, signedInAccount } from "@/app/signed-in";
import { SettingsView } from "@/app/settings/settings-view";
import { loadAccountSettings } from "@/lib/accounts/settings-store";
import { HOME_COOKIE, readHome } from "@/lib/web/home";
import { telegramSettingsOn } from "@/lib/web/telegram-flag";

export default function TelegramSettingsPage() {
  if (!telegramSettingsOn()) notFound();
  if (!publicAuthConfigured()) return <MissingAuthConfig />;

  return (
    <Suspense fallback={<SettingsFallback />}>
      <SettingsContent />
    </Suspense>
  );
}

function SettingsFallback() {
  return (
    <AppShell current="settings" name="">
      <SettingsSkeleton />
    </AppShell>
  );
}

async function SettingsContent() {
  const account = await signedInAccount();
  if (account.kind === "signed-out") redirect("/");
  if (account.kind === "error") {
    return (
      <AppShell current="settings" name="">
        <div className="mx-auto w-full max-w-5xl px-4 py-8">
          <p className="text-sm text-danger" role="alert">
            {account.message}
          </p>
        </div>
      </AppShell>
    );
  }

  let data;
  try {
    data = await readSettingsInputs(account.settings.supabase, account.userId);
  } catch (error) {
    return (
      <AppShell current="settings" ownerId={account.userId} name={account.profile.preferredName.trim()}>
        <div className="mx-auto w-full max-w-5xl px-4 py-8">
          <p className="text-sm text-danger" role="alert">
            {error instanceof Error ? error.message : "Settings could not be loaded."}
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell current="settings" ownerId={account.userId} name={account.profile.preferredName.trim()}>
      <div className="mx-auto w-full max-w-5xl px-4 pt-4">
        <Link href="/settings" className="inline-flex items-center gap-1 text-sm font-medium text-accent">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
          Settings
        </Link>
      </div>
      <SettingsView key={account.userId} ownerId={account.userId} refreshKey={data.refreshKey} initial={data.settings} home={data.home} only="telegram" />
    </AppShell>
  );
}

/** The read stamp invalidates deferred resources after an explicit server refresh. */
async function readSettingsInputs(database: Parameters<typeof loadAccountSettings>[0], ownerId: string) {
  const [settings, cookieStore] = await Promise.all([loadAccountSettings(database, ownerId), cookies()]);
  return { settings, home: readHome(cookieStore.get(HOME_COOKIE)?.value), refreshKey: randomUUID() };
}
