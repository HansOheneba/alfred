import { fitTime, SLOT_RANGE, type SlotKey } from "@/lib/reminders/slot-range";

export type CheckinFrequency = "off" | "once" | "three";
export type CheckinFlags = { morning: boolean; commute: boolean; evening: boolean };

export const CHECKIN_FREQUENCIES: readonly { value: CheckinFrequency; label: string }[] = [
  { value: "once", label: "Once a day" },
  { value: "three", label: "Three times a day" },
];

export const SETTINGS_FREQUENCIES: readonly { value: CheckinFrequency; label: string }[] = [...CHECKIN_FREQUENCIES, { value: "off", label: "Off" }];

export const frequencyOf = (on: CheckinFlags): CheckinFrequency =>
  on.morning && on.commute && on.evening ? "three" : on.morning || on.commute || on.evening ? "once" : "off";

export const flagsFor = (frequency: CheckinFrequency): CheckinFlags =>
  frequency === "off" ? { morning: false, commute: false, evening: false } : { morning: frequency === "three", commute: frequency === "three", evening: true };

export function slotForTime(time: string): SlotKey {
  const [hours, minutes] = time.split(":").map(Number);
  const minute = hours * 60 + minutes;
  return minute < SLOT_RANGE.commute.from ? "morning" : minute <= SLOT_RANGE.commute.to ? "commute" : "evening";
}

export const onlySlot = (slot: SlotKey): CheckinFlags => ({ morning: slot === "morning", commute: slot === "commute", evening: slot === "evening" });

export type CheckinTimes = { morningEnabled: boolean; commuteEnabled: boolean; eveningEnabled: boolean; morningTime: string; commuteTime: string; eveningTime: string };
const TIME_KEY = { morning: "morningTime", commute: "commuteTime", evening: "eveningTime" } as const;

export function pickCheckinTime<T extends CheckinTimes>(times: T, slot: SlotKey, value: string): T {
  const on = { morning: times.morningEnabled, commute: times.commuteEnabled, evening: times.eveningEnabled };
  if (frequencyOf(on) === "three") return { ...times, [TIME_KEY[slot]]: fitTime(slot, value) };
  const moved = slotForTime(value);
  const flags = onlySlot(moved);
  return { ...times, morningEnabled: flags.morning, commuteEnabled: flags.commute, eveningEnabled: flags.evening, [TIME_KEY[moved]]: value };
}
