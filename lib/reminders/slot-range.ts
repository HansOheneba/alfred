/**
 * Each check-in keeps to its part of the day, always: morning 12:00 AM–11:59 AM,
 * afternoon 12 PM–4:59 PM, evening 5 PM–11:59 PM. Safe to use in the browser.
 */
export type SlotKey = "morning" | "commute" | "evening";

export const SLOT_RANGE: Record<SlotKey, { from: number; to: number }> = {
  morning: { from: 0, to: 11 * 60 + 59 },
  commute: { from: 12 * 60, to: 16 * 60 + 59 },
  evening: { from: 17 * 60, to: 23 * 60 + 59 },
};

export function minuteFits(slot: SlotKey, minute: number): boolean {
  const { from, to } = SLOT_RANGE[slot];
  return Number.isInteger(minute) && minute >= from && minute <= to;
}

/** A time outside the range moves to the nearest end of it. */
export function fitMinute(slot: SlotKey, minute: number): number {
  const { from, to } = SLOT_RANGE[slot];
  return Math.min(to, Math.max(from, minute));
}

const asTime = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** The same for an "HH:MM" value from a time picker. Anything unreadable is left as it is. */
export function fitTime(slot: SlotKey, time: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(time);
  if (!match) return time;
  return asTime(fitMinute(slot, Number(match[1]) * 60 + Number(match[2])));
}

/** min and max for an <input type="time">. */
export function timeBounds(slot: SlotKey): { min: string; max: string } {
  return { min: asTime(SLOT_RANGE[slot].from), max: asTime(SLOT_RANGE[slot].to) };
}
