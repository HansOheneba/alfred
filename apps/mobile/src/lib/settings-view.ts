/** What the Settings tab shows, from GET /api/settings (lib/web/app-settings.ts). No imports, so the root suite can check it. */

type CheckIn = { on: boolean; time: string };

export type AppSettings = {
  name: string;
  email: string;
  hasPassword: boolean;
  currency: string;
  timezone: string;
  /** The commute check-in is the one the web calls Afternoon. */
  checkins: { morning: CheckIn; commute: CheckIn; evening: CheckIn };
  budgetAlerts: boolean;
  newsEmails: boolean;
  /** The weekly goal and badges. */
  milestones: boolean;
};

/** How often check-ins come, in the web's words: all three on, none, or any one. */
export function checkinFrequency({ morning, commute, evening }: AppSettings['checkins']): string {
  if (morning.on && commute.on && evening.on) return 'Three times a day';
  return morning.on || commute.on || evening.on ? 'Once a day' : 'Off';
}

/** "19:00" as "7:00 PM". */
export function clock(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

/** The check-ins that are on, morning first, each with its time. */
export function checkinTimes(checkins: AppSettings['checkins']): { label: string; time: string }[] {
  const slots = [['Morning', checkins.morning], ['Afternoon', checkins.commute], ['Evening', checkins.evening]] as const;
  return slots.filter(([, item]) => item.on).map(([label, item]) => ({ label, time: clock(item.time) }));
}
