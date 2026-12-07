"use client";

import { NotificationsSection, type NotificationSettingsData } from "@/app/settings/notifications-section";

export function AutomationsSection({ ownerId, preview = false, initialNotifications }: {
  ownerId?: string;
  preview?: boolean;
  initialNotifications?: NotificationSettingsData;
}) {
  return <div className="flex flex-col gap-5">
    <header>
      <h2 className="font-display text-lg font-medium tracking-tight">Automations</h2>
      <p className="mt-1 text-sm leading-6 text-muted">How Alfred keeps you up to date.</p>
    </header>
    <section id="automations-notifications" className="scroll-mt-6" aria-label="Automation notification choices">
      <NotificationsSection key={ownerId ?? "session"} ownerId={ownerId} preview={preview} initial={initialNotifications} />
    </section>
  </div>;
}
