import type { Status as LoggingStatus } from './automation-view';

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

export type CheckinFrequency = 'off' | 'once' | 'three';
export const SETTINGS_FREQUENCIES: readonly { value: CheckinFrequency; label: string }[] = [
  { value: 'three', label: '3 a day' },
  { value: 'once', label: 'Once' },
  { value: 'off', label: 'Off' },
];

type Flags = Record<SlotKey, boolean>;

export const frequencyOf = (on: Flags): CheckinFrequency =>
  on.morning && on.commute && on.evening ? 'three' : on.morning || on.commute || on.evening ? 'once' : 'off';

export const flagsFor = (frequency: CheckinFrequency): Flags =>
  frequency === 'off' ? { morning: false, commute: false, evening: false } : { morning: frequency === 'three', commute: frequency === 'three', evening: true };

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

export function pickCheckinTime(times: CheckinTimes, slot: SlotKey, value: string): CheckinTimes {
  const on = { morning: times.morningEnabled, commute: times.commuteEnabled, evening: times.eveningEnabled };
  if (frequencyOf(on) === 'three') return { ...times, [TIME[slot]]: fitTime(slot, value) };
  const moved = slotForTime(value);
  return { ...times, morningEnabled: moved === 'morning', commuteEnabled: moved === 'commute', eveningEnabled: moved === 'evening', [TIME[moved]]: value };
}

export type SettingsPatch = Partial<{ preferredName: string; currency: string } & CheckinTimes>;

export function applyPatch(settings: AppSettings, patch: SettingsPatch): AppSettings {
  const checkins = { ...settings.checkins };
  for (const slot of SLOTS) checkins[slot] = { on: patch[ENABLED[slot]] ?? checkins[slot].on, time: patch[TIME[slot]] ?? checkins[slot].time };
  return { ...settings, name: patch.preferredName?.trim() ?? settings.name, currency: patch.currency ?? settings.currency, checkins };
}

export function checkinTimes(checkins: AppSettings['checkins']): { slot: SlotKey; label: string; time: string }[] {
  return SLOTS.filter((slot) => checkins[slot].on).map((slot) => ({ slot, label: SLOT_LABEL[slot], time: checkins[slot].time }));
}

export type Change = { kind: 'patch'; patch: SettingsPatch } | { kind: 'switch'; key: Switch; on: boolean };

export const applyChange = (settings: AppSettings, change: Change): AppSettings =>
  change.kind === 'patch' ? applyPatch(settings, change.patch) : { ...settings, [change.key]: change.on };

export const WHOLE_DAY = { from: 0, to: 23 * 60 + 59 };
const RANGE_HINT: Record<SlotKey, string> = { morning: 'Any time before noon', commute: 'Any time from noon to 5', evening: 'Any time from 5 on' };

export type TimeChoice = { slot: SlotKey; title: string; hint: string; range: { from: number; to: number }; others: number[] };

/** What the page for changing one check-in's time offers. With one check-in a day, any hour will do. */
export function timeChoice(checkins: AppSettings['checkins'], slot: SlotKey): TimeChoice {
  const three = SLOTS.every((item) => checkins[item].on);
  return {
    slot,
    title: three ? `${SLOT_LABEL[slot]} check-in` : 'Your check-in',
    hint: three ? RANGE_HINT[slot] : 'Any time of day',
    range: three ? SLOT_RANGE[slot] : WHOLE_DAY,
    others: three ? SLOTS.filter((item) => item !== slot).map((item) => minuteOf(checkins[item].time)) : [],
  };
}

export const clockText = (time: string, locale?: string) =>
  new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, 0, minuteOf(time)));

export function checkinsValue(checkins: AppSettings['checkins'], locale?: string): string {
  const times = checkinTimes(checkins);
  return times.length > 1 ? `${times.length} a day` : times.length ? clockText(times[0].time, locale) : 'Off';
}

/** Africa/Accra reads as Accra time. */
export const zoneName = (timezone: string) => (timezone.includes('/') ? `${timezone.slice(timezone.lastIndexOf('/') + 1).replace(/_/g, ' ')} time` : timezone);

export type PhoneAlerts = 'allowed' | 'off' | 'blocked';

export type AlertRow = { key: Switch; label: string; detail: string; on: boolean; disabled: boolean };

/** `phone` is null when this phone can't say, and then budget alerts keep their own switch. */
export function alertRows(settings: Pick<AppSettings, Switch>, phone: PhoneAlerts | null): AlertRow[] {
  const quiet = phone === 'off' || phone === 'blocked';
  return [
    { key: 'budgetAlerts', label: 'Budget alerts', detail: quiet ? 'Needs notifications on this iPhone' : 'When a budget is nearly used up', on: settings.budgetAlerts && !quiet, disabled: quiet },
    { key: 'milestones', label: 'Weekly goal and badges', detail: 'When you reach one', on: settings.milestones, disabled: false },
    { key: 'newsEmails', label: 'News from Alfred', detail: 'By email', on: settings.newsEmails, disabled: false },
  ];
}

export function alertsValue(settings: Pick<AppSettings, Switch>, phone: PhoneAlerts | null): 'On' | 'Off' {
  if (phone) return phone === 'allowed' ? 'On' : 'Off';
  return settings.budgetAlerts || settings.milestones || settings.newsEmails ? 'On' : 'Off';
}

export const APPEARANCES = [
  { value: 'auto', label: 'Match phone' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const;
export type AppearanceChoice = (typeof APPEARANCES)[number]['value'];

export const START_SCREENS = [
  { value: 'chat', label: 'Alfred', detail: 'Open to your chat' },
  { value: 'dashboard', label: 'Dashboard', detail: 'Open to your month' },
] as const;
export type StartScreen = (typeof START_SCREENS)[number]['value'];

export const labelOf = <T extends string>(choices: readonly { value: T; label: string }[], value: T) => choices.find((item) => item.value === value)?.label ?? '';

/** Where opening the app from its icon lands. A link or a notification keeps its own page. */
export function openingPath(path: string, start: StartScreen): string {
  const root = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/*$/i.test(path);
  return root && start === 'dashboard' ? '/dashboard' : path;
}

const LOGGING_VALUE: Record<Exclude<LoggingStatus['kind'], 'unfit'>, string> = { on: 'On', off: 'Off', waiting: 'Waiting', needs_ai: 'Waiting', problem: 'Needs a fix' };

/** In step with the page the row opens. null hides the row: Alfred can't read this currency's texts, and nothing is on. */
export const loggingValue = (status: LoggingStatus): string | null => (status.kind === 'unfit' ? (status.on ? 'On' : null) : LOGGING_VALUE[status.kind]);
