/**
 * How often check-ins come: the evening one alone, or morning, afternoon and
 * evening. Saved as the three enabled flags; all three on is "three", anything
 * else is "once".
 */
export type CheckinFrequency = "once" | "three";
export type CheckinFlags = { morning: boolean; commute: boolean; evening: boolean };

export const CHECKIN_FREQUENCIES: readonly { value: CheckinFrequency; label: string }[] = [
  { value: "once", label: "Once a day" },
  { value: "three", label: "Three times a day" },
];

export const frequencyOf = (on: CheckinFlags): CheckinFrequency => (on.morning && on.commute && on.evening ? "three" : "once");

export const flagsFor = (frequency: CheckinFrequency): CheckinFlags => ({ morning: frequency === "three", commute: frequency === "three", evening: true });
