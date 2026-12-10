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

export type SlotKey = keyof AppSettings['checkins'];
export type Switch = 'budgetAlerts' | 'newsEmails' | 'milestones';

/** How often check-ins come, in the web Settings' order and words. */
export type CheckinFrequency = 'off' | 'once' | 'three';
export const SETTINGS_FREQUENCIES: readonly { value: CheckinFrequency; label: string }[] = [
  { value: 'once', label: 'Once a day' },
  { value: 'three', label: 'Three times a day' },
  { value: 'off', label: 'Off' },
];

type Flags = Record<SlotKey, boolean>;

export const frequencyOf = (on: Flags): CheckinFrequency =>
  on.morning && on.commute && on.evening ? 'three' : on.morning || on.commute || on.evening ? 'once' : 'off';

/** Once a day starts as the evening check-in. */
export const flagsFor = (frequency: CheckinFrequency): Flags =>
  frequency === 'off' ? { morning: false, commute: false, evening: false } : { morning: frequency === 'three', commute: frequency === 'three', evening: true };

/** Each check-in keeps to its part of the day, in minutes after midnight. */
export const SLOT_RANGE: Record<SlotKey, { from: number; to: number }> = {
  morning: { from: 0, to: 11 * 60 + 59 },
  commute: { from: 12 * 60, to: 16 * 60 + 59 },
  evening: { from: 17 * 60, to: 23 * 60 + 59 },
};

const SLOT_LABEL: Record<SlotKey, string> = { morning: 'Morning', commute: 'Afternoon', evening: 'Evening' };
const SLOTS: readonly SlotKey[] = ['morning', 'commute', 'evening'];

export const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const timeOf = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

const fitTime = (slot: SlotKey, time: string) => timeOf(Math.min(SLOT_RANGE[slot].to, Math.max(SLOT_RANGE[slot].from, minuteOf(time))));
const slotForTime = (time: string): SlotKey =>
  minuteOf(time) < SLOT_RANGE.commute.from ? 'morning' : minuteOf(time) <= SLOT_RANGE.commute.to ? 'commute' : 'evening';

/** The fields PATCH /api/settings takes for check-ins. */
export type CheckinTimes = { morningEnabled: boolean; commuteEnabled: boolean; eveningEnabled: boolean; morningTime: string; commuteTime: string; eveningTime: string };
const ENABLED = { morning: 'morningEnabled', commute: 'commuteEnabled', evening: 'eveningEnabled' } as const;
const TIME = { morning: 'morningTime', commute: 'commuteTime', evening: 'eveningTime' } as const;

export const checkinFields = (checkins: AppSettings['checkins']): CheckinTimes => ({
  morningEnabled: checkins.morning.on,
  commuteEnabled: checkins.commute.on,
  eveningEnabled: checkins.evening.on,
  morningTime: checkins.morning.time,
  commuteTime: checkins.commute.time,
  eveningTime: checkins.evening.time,
});

/**
 * A time picked for a check-in. Three a day keeps each one inside its part of the day;
 * once a day moves the single check-in to the part of the day the time falls in.
 */
export function pickCheckinTime(times: CheckinTimes, slot: SlotKey, value: string): CheckinTimes {
  const on = { morning: times.morningEnabled, commute: times.commuteEnabled, evening: times.eveningEnabled };
  if (frequencyOf(on) === 'three') return { ...times, [TIME[slot]]: fitTime(slot, value) };
  const moved = slotForTime(value);
  return { ...times, morningEnabled: moved === 'morning', commuteEnabled: moved === 'commute', eveningEnabled: moved === 'evening', [TIME[moved]]: value };
}

/** What the app changes through PATCH /api/settings. */
export type SettingsPatch = Partial<{ preferredName: string; currency: string } & CheckinTimes>;

/** Settings as they will read once a change saves, to show it while it does. */
export function applyPatch(settings: AppSettings, patch: SettingsPatch): AppSettings {
  const checkins = { ...settings.checkins };
  for (const slot of SLOTS) checkins[slot] = { on: patch[ENABLED[slot]] ?? checkins[slot].on, time: patch[TIME[slot]] ?? checkins[slot].time };
  return { ...settings, name: patch.preferredName?.trim() ?? settings.name, currency: patch.currency ?? settings.currency, checkins };
}

export function checkinFrequency(checkins: AppSettings['checkins']): string {
  const value = frequencyOf({ morning: checkins.morning.on, commute: checkins.commute.on, evening: checkins.evening.on });
  return SETTINGS_FREQUENCIES.find((item) => item.value === value)?.label ?? '';
}

export function clock(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

/** The check-ins that are on, the commute one named Afternoon, each with its "HH:MM" time. */
export function checkinTimes(checkins: AppSettings['checkins']): { slot: SlotKey; label: string; time: string }[] {
  return SLOTS.filter((slot) => checkins[slot].on).map((slot) => ({ slot, label: SLOT_LABEL[slot], time: checkins[slot].time }));
}
