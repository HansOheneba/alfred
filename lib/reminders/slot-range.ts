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

export function fitMinute(slot: SlotKey, minute: number): number {
  const { from, to } = SLOT_RANGE[slot];
  return Math.min(to, Math.max(from, minute));
}

const asTime = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

export function fitTime(slot: SlotKey, time: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(time);
  if (!match) return time;
  return asTime(fitMinute(slot, Number(match[1]) * 60 + Number(match[2])));
}

export function timeBounds(slot: SlotKey): { min: string; max: string } {
  return { min: asTime(SLOT_RANGE[slot].from), max: asTime(SLOT_RANGE[slot].to) };
}
