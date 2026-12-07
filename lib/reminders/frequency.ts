import { fitTime, SLOT_RANGE, type SlotKey } from "@/lib/reminders/slot-range";

/**
 * How often check-ins come: never, once a day, or morning, afternoon and
 * evening. Saved as the three enabled flags: all three on is "three", none is
 * "off", anything else is "once". Once a day is whichever one is on, so a
 * check-in at 1 PM is the afternoon one, with its name and icon.
 */
export type CheckinFrequency = "off" | "once" | "three";
export type CheckinFlags = { morning: boolean; commute: boolean; evening: boolean };

/** Onboarding asks only once or three times: Off is for Settings. */
export const CHECKIN_FREQUENCIES: readonly { value: CheckinFrequency; label: string }[] = [
  { value: "once", label: "Once a day" },
  { value: "three", label: "Three times a day" },
];

export const SETTINGS_FREQUENCIES: readonly { value: CheckinFrequency; label: string }[] = [...CHECKIN_FREQUENCIES, { value: "off", label: "Off" }];

export const frequencyOf = (on: CheckinFlags): CheckinFrequency =>
  on.morning && on.commute && on.evening ? "three" : on.morning || on.commute || on.evening ? "once" : "off";

/** Once a day starts as the evening check-in. */
export const flagsFor = (frequency: CheckinFrequency): CheckinFlags =>
  frequency === "off" ? { morning: false, commute: false, evening: false } : { morning: frequency === "three", commute: frequency === "three", evening: true };

/** The part of the day an "HH:MM" time falls in: before noon is morning, then afternoon until 5 PM, then evening. */
export function slotForTime(time: string): SlotKey {
  const [hours, minutes] = time.split(":").map(Number);
  const minute = hours * 60 + minutes;
  return minute < SLOT_RANGE.commute.from ? "morning" : minute <= SLOT_RANGE.commute.to ? "commute" : "evening";
}

/** Once a day at a time: only that part of the day's check-in is on. */
export const onlySlot = (slot: SlotKey): CheckinFlags => ({ morning: slot === "morning", commute: slot === "commute", evening: slot === "evening" });

export type CheckinTimes = { morningEnabled: boolean; commuteEnabled: boolean; eveningEnabled: boolean; morningTime: string; commuteTime: string; eveningTime: string };
const TIME_KEY = { morning: "morningTime", commute: "commuteTime", evening: "eveningTime" } as const;

/**
 * A time picked for a check-in. Three a day keeps each one inside its part of the day;
 * once a day moves the single check-in to the part of the day the time falls in.
 */
export function pickCheckinTime<T extends CheckinTimes>(times: T, slot: SlotKey, value: string): T {
  const on = { morning: times.morningEnabled, commute: times.commuteEnabled, evening: times.eveningEnabled };
  if (frequencyOf(on) === "three") return { ...times, [TIME_KEY[slot]]: fitTime(slot, value) };
  const moved = slotForTime(value);
  const flags = onlySlot(moved);
  return { ...times, morningEnabled: flags.morning, commuteEnabled: flags.commute, eveningEnabled: flags.evening, [TIME_KEY[moved]]: value };
}
