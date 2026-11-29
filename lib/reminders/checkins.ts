import type { ReminderStrength } from "@/lib/onboarding/answers";
import { reminderText, type ReminderKind } from "@/lib/reminders/due";

export type CheckinChannel = "push" | "telegram";

export type CheckinOwner = {
  ownerId: string;
  name: string;
  timezone: string;
  strength: ReminderStrength;
  slots: { slot: ReminderKind; enabled: boolean; minute: number }[];
  /** Telegram chat, once they have linked it. */
  chatId: number | null;
  hasPush: boolean;
};

export type DueCheckin = {
  ownerId: string;
  slot: ReminderKind;
  /** 0 is the check-in itself; each later round is 15 minutes on. */
  round: number;
  localDate: string;
  /** Minutes after local midnight the check-in was set for. */
  slotMinute: number;
  channels: CheckinChannel[];
};

/** Minutes between repeats. */
export const ROUND_MINUTES = 15;
/** Repeats go on for two hours at most. */
const LAST_ROUND = 8;
/** No repeats from 10 PM local; the check-in itself still goes out. */
const QUIET_FROM = 22 * 60;
/** Telegram asks again when a check-in is still unanswered after an hour. */
const TELEGRAM_ROUND = 4;

export function localMinute(now: Date, timeZone: string): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = Number(value("hour")) % 24;
  return { date: `${value("year")}-${value("month")}-${value("day")}`, minute: hour * 60 + Number(value("minute")) };
}

/**
 * The rules, by how hard someone asked Alfred to push:
 * - Gentle: one notification at the check-in's time.
 * - Persistent: that, then again every 15 minutes until they answer.
 * - Won't let go: the same repeats, and the app goes full screen at the
 *   check-in's time until they answer (see CheckinTakeover).
 * Each check-in stands alone: answering 8 AM doesn't answer 1 PM.
 *
 * The check-in round due right now for one person, if any. Only the latest
 * enabled check-in counts: once the next one's time comes, the earlier one stops
 * repeating. A round missed by a late scheduler is skipped, never sent in a burst.
 */
export function dueCheckin(owner: CheckinOwner, now: Date): DueCheckin | null {
  let local: { date: string; minute: number };
  try { local = localMinute(now, owner.timezone); } catch { return null; }
  const started = owner.slots.filter((slot) => slot.enabled && slot.minute <= local.minute).sort((a, b) => b.minute - a.minute)[0];
  if (!started) return null;
  const round = Math.floor((local.minute - started.minute) / ROUND_MINUTES);
  const lastRound = owner.strength === "gentle" ? 0 : LAST_ROUND;
  if (round > lastRound) return null;
  if (round > 0 && local.minute >= QUIET_FROM) return null;

  const channels: CheckinChannel[] = [];
  if (owner.hasPush) channels.push("push");
  if (owner.chatId !== null && (round === 0 || (round === TELEGRAM_ROUND && owner.strength !== "gentle"))) channels.push("telegram");
  if (!channels.length) return null;
  return { ownerId: owner.ownerId, slot: started.slot, round, localDate: local.date, slotMinute: started.minute, channels };
}

const NUDGES = [
  "Still nothing logged. What did you spend?",
  "Quick one: anything to log? Even small things count.",
  "Still waiting on today. What did you spend?",
];

/** What a check-in says. The first round asks; later rounds nudge. */
export function checkinText(slot: ReminderKind, round: number, name: string): string {
  if (round === 0) return reminderText(slot, name);
  const nudge = NUDGES[(round - 1) % NUDGES.length];
  return name.trim() ? `${name.trim()}, ${nudge[0].toLowerCase()}${nudge.slice(1)}` : nudge;
}

/** A check-in's time as people read it, like "7:00 PM". */
export function slotClock(minute: number): string {
  const hours = Math.floor(minute / 60), minutes = minute % 60;
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours >= 12 ? "PM" : "AM"}`;
}

export const SLOT_NAMES: Record<ReminderKind, string> = { morning: "Morning check-in", commute: "Afternoon check-in", evening: "Evening check-in" };
