import type { AccountSettings } from "@/lib/accounts/settings-store";

type CheckIn = { on: boolean; time: string };

/** What the iPhone app's Settings tab shows, read-only for now. Nothing about Telegram or bank texts. */
export type AppSettings = {
  name: string;
  email: string;
  hasPassword: boolean;
  currency: string;
  timezone: string;
  /** Each check-in and its "HH:MM" time; the commute one is the afternoon check-in. */
  checkins: { morning: CheckIn; commute: CheckIn; evening: CheckIn };
  budgetAlerts: boolean;
  newsEmails: boolean;
  /** The weekly goal and badges. */
  milestones: boolean;
};

export function appSettings(
  account: AccountSettings,
  user: { email: string | null; hasPassword: boolean },
  flags: Pick<AppSettings, "budgetAlerts" | "newsEmails" | "milestones">,
): AppSettings {
  return {
    name: account.preferredName.trim(),
    email: user.email ?? "",
    hasPassword: user.hasPassword,
    currency: account.currency,
    timezone: account.timezone,
    checkins: {
      morning: { on: account.morningEnabled, time: account.morningTime },
      commute: { on: account.commuteEnabled, time: account.commuteTime },
      evening: { on: account.eveningEnabled, time: account.eveningTime },
    },
    budgetAlerts: flags.budgetAlerts,
    newsEmails: flags.newsEmails,
    milestones: flags.milestones,
  };
}
