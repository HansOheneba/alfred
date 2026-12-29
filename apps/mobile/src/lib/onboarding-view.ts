import { currencyIn, lunchIn, nameOf } from './onboarding-currencies';
import { minuteOf, SLOT_RANGE, timeOf } from './settings-view';

export const SLOTS = ['morning', 'afternoon', 'evening'] as const;
export type Slot = (typeof SLOTS)[number];

export type Frequency = 'once' | 'three';
export const FREQUENCIES: readonly { value: Frequency; label: string }[] = [
  { value: 'once', label: 'Once a day' },
  { value: 'three', label: 'Three times a day' },
];

export type Answers = { name: string; currency: string; times: Record<Slot, string>; frequency: Frequency };

/** What this phone and this server can do; a step that needs one of these is left out without it. */
export type Offers = { notifications: boolean; balanceTexts: boolean };

type Step = {
  id: 'name' | 'currency' | 'times' | 'frequency' | 'notifications' | 'texts' | 'spend';
  needs?: keyof Offers;
  /** Continue sends every answer so far. */
  saves?: boolean;
  /** The answer as the person's own bubble on the next step. */
  said?: (answers: Answers) => string;
};
export type StepId = Step['id'];

export const STEPS: readonly Step[] = [
  { id: 'name', said: ({ name }) => name },
  { id: 'currency', said: ({ currency }) => nameOf(currency) },
  { id: 'times' },
  { id: 'frequency', saves: true, said: ({ frequency }) => FREQUENCIES.find((item) => item.value === frequency)!.label },
  { id: 'notifications', needs: 'notifications' },
  { id: 'texts', needs: 'balanceTexts' },
  { id: 'spend' },
];

export const stepsFor = (offers: Offers): readonly Step[] => STEPS.filter((step) => !step.needs || offers[step.needs]);

/** `saved` once the server has the answers. */
export type Progress = { at: StepId; answers: Answers; saved: boolean };

/** The step they left, or the next one still on offer. */
export function placeIn(steps: readonly Step[], at: StepId): number {
  const left = STEPS.findIndex((step) => step.id === at);
  return steps.findIndex((step) => STEPS.indexOf(step) >= left);
}

/** Null past either end. */
export function moved(progress: Progress, steps: readonly Step[], by: 1 | -1): Progress | null {
  const to = steps[placeIn(steps, progress.at) + by];
  return to ? { ...progress, at: to.id } : null;
}

export function saidBefore(steps: readonly Step[], { at, answers }: Progress): string | null {
  return steps[placeIn(steps, at) - 1]?.said?.(answers) ?? null;
}

export type ServerStatus = { onboarded: boolean; takesAnswers: boolean; suggestedName: string; nearby: string[] };

/** `takesAnswers` is false on a server from before the app could save them. */
export function readStatus(body: unknown): ServerStatus | null {
  const { ok, onboarded, suggestedName, nearbyCurrencies } = (body ?? {}) as Record<string, unknown>;
  if (ok !== true || typeof onboarded !== 'boolean') return null;
  return {
    onboarded,
    takesAnswers: Array.isArray(nearbyCurrencies),
    suggestedName: typeof suggestedName === 'string' ? suggestedName : '',
    nearby: Array.isArray(nearbyCurrencies) ? nearbyCurrencies.filter((code) => typeof code === 'string') : [],
  };
}

export type Kept = Progress | 'finished' | null;

/** Someone who finished on the web is done, even if they had started here. */
export function needsOnboarding(status: ServerStatus | null, kept: Kept): boolean {
  if (kept === 'finished') return false;
  if (!status) return kept !== null;
  if (status.onboarded) return kept?.saved === true;
  return status.takesAnswers;
}

const FIRST_TIMES: Record<Slot, string> = { morning: '08:00', afternoon: '13:00', evening: '19:00' };

export function firstProgress(status: ServerStatus | null, locale: string): Progress {
  const currency = currencyIn(regionOf(locale)) ?? status?.nearby[0] ?? 'USD';
  return { at: 'name', answers: { name: status?.suggestedName ?? '', currency, times: FIRST_TIMES, frequency: 'three' }, saved: false };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function readKept(text: string | null): Kept {
  if (!text) return null;
  try {
    const kept = JSON.parse(text);
    if (kept === 'finished') return kept;
    const { at, saved, answers } = kept as Progress;
    const known = STEPS.some((step) => step.id === at) && typeof saved === 'boolean';
    const { name, currency, times, frequency } = answers;
    const right = typeof name === 'string' && /^[A-Z]{3}$/.test(currency) && SLOTS.every((slot) => TIME.test(times[slot])) && FREQUENCIES.some((item) => item.value === frequency);
    return known && right ? { at, saved, answers: { name, currency, times, frequency } } : null;
  } catch {
    return null;
  }
}

/** iOS keeps a region chosen apart from the language as `rg`: en-US-u-rg-ghzzzz. */
export function regionOf(locale: string): string | null {
  const region = /\brg[-=]([a-z]{2})zzzz/i.exec(locale)?.[1] ?? /[-_]([A-Z]{2})(?![A-Za-z0-9])/.exec(locale)?.[1];
  return region?.toUpperCase() ?? null;
}

const COMMON = ['GHS', 'NGN', 'USD'];
const SHOWN = 3;

/** Their own first, then the common ones. One picked from the full list joins at the top. */
export function currencyRows(own: string, picked: string): string[] {
  const rows = [...new Set([own, ...COMMON])].slice(0, SHOWN);
  return rows.includes(picked) ? rows : [picked, ...rows.slice(0, SHOWN - 1)];
}

const RANGE = { morning: SLOT_RANGE.morning, afternoon: SLOT_RANGE.commute, evening: SLOT_RANGE.evening } as const;
export const rangeOf = (slot: Slot) => RANGE[slot];
export const slotName = (slot: Slot) => slot.charAt(0).toUpperCase() + slot.slice(1);

export function clock(time: string): string {
  const minute = minuteOf(time);
  const hour = Math.floor(minute / 60);
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

export const setTime = (times: Answers['times'], slot: Slot, minute: number): Answers['times'] => ({
  ...times,
  [slot]: timeOf(Math.min(RANGE[slot].to, Math.max(RANGE[slot].from, minute))),
});

export const slotsOn = (frequency: Frequency): readonly Slot[] => (frequency === 'three' ? SLOTS : ['evening']);

export function timesSaid(times: Answers['times'], frequency: Frequency): string {
  const said = slotsOn(frequency).map((slot) => clock(times[slot]));
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said[0];
}

export function checkInText(slot: Slot, name: string): string {
  if (slot === 'morning') return `Morning, ${name}! Anything to log from last night?`;
  if (slot === 'afternoon') return `Good afternoon, ${name}! Spent anything since this morning?`;
  return `${name}, evening check-in. How did today go?`;
}

/** The body of POST /api/onboarding. */
export function answersBody({ name, currency, times, frequency }: Answers) {
  const on = slotsOn(frequency);
  const checkIn = (slot: Slot) => ({ enabled: on.includes(slot), time: times[slot] });
  return { preferredName: name, currency, checkIns: { morning: checkIn('morning'), afternoon: checkIn('afternoon'), evening: checkIn('evening') } };
}

/** Plain enough for the server to read without the model, as on the web. */
export const firstSpend = (currency: string) => `Spent ${lunchIn(currency).toLocaleString('en-US')} on lunch`;
