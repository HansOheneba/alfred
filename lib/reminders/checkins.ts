import type { ReminderKind } from "@/lib/reminders/due";

export type CheckinChannel = "push" | "telegram";

export type CheckinOwner = {
  ownerId: string;
  name: string;
  timezone: string;
  slots: { slot: ReminderKind; enabled: boolean; minute: number }[];
  /** Telegram chat, once they have linked it. */
  chatId: number | null;
  hasPush: boolean;
};

export type DueCheckin = {
  ownerId: string;
  slot: ReminderKind;
  localDate: string;
  /** Minutes after local midnight the check-in was set for. */
  slotMinute: number;
  channels: CheckinChannel[];
};

/** How long after its time a check-in can still go out, for a scheduler that runs late. */
export const SEND_WINDOW_MINUTES = 15;

export function localMinute(now: Date, timeZone: string): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = Number(value("hour")) % 24;
  return { date: `${value("year")}-${value("month")}-${value("day")}`, minute: hour * 60 + Number(value("minute")) };
}

/**
 * The check-in due right now for one person, if any. Each check-in goes out
 * once at its time, as a notification (and on Telegram once linked); it never
 * repeats. Each stands alone: answering 8 AM doesn't answer 1 PM. A check-in
 * missed by a scheduler more than 15 minutes late is skipped.
 */
export function dueCheckin(owner: CheckinOwner, now: Date): DueCheckin | null {
  let local: { date: string; minute: number };
  try { local = localMinute(now, owner.timezone); } catch { return null; }
  const started = owner.slots.filter((slot) => slot.enabled && slot.minute <= local.minute).sort((a, b) => b.minute - a.minute)[0];
  if (!started || local.minute - started.minute >= SEND_WINDOW_MINUTES) return null;

  const channels: CheckinChannel[] = [];
  if (owner.hasPush) channels.push("push");
  if (owner.chatId !== null) channels.push("telegram");
  if (!channels.length) return null;
  return { ownerId: owner.ownerId, slot: started.slot, localDate: local.date, slotMinute: started.minute, channels };
}

/** A check-in's time as people read it, like "7:00 PM". */
export function slotClock(minute: number): string {
  const hours = Math.floor(minute / 60), minutes = minute % 60;
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours >= 12 ? "PM" : "AM"}`;
}

export const SLOT_NAMES: Record<ReminderKind, string> = { morning: "Morning check-in", commute: "Afternoon check-in", evening: "Evening check-in" };
