type CheckIn = { on: boolean; time: string };

export type AppSettings = {
  name: string;
  email: string;
  hasPassword: boolean;
  currency: string;
  timezone: string;
  checkins: { morning: CheckIn; commute: CheckIn; evening: CheckIn };
  budgetAlerts: boolean;
  newsEmails: boolean;
  milestones: boolean;
};

export function checkinFrequency({ morning, commute, evening }: AppSettings['checkins']): string {
  if (morning.on && commute.on && evening.on) return 'Three times a day';
  return morning.on || commute.on || evening.on ? 'Once a day' : 'Off';
}

export function clock(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

export function checkinTimes(checkins: AppSettings['checkins']): { label: string; time: string }[] {
  const slots = [['Morning', checkins.morning], ['Afternoon', checkins.commute], ['Evening', checkins.evening]] as const;
  return slots.filter(([, item]) => item.on).map(([label, item]) => ({ label, time: clock(item.time) }));
}
