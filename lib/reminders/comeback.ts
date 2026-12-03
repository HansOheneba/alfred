import { addDays } from "@/lib/finance/dates";
import { reminderText, type ReminderKind } from "@/lib/reminders/due";

/**
 * The comeback ladder. When someone goes quiet, check-ins change by the day
 * instead of repeating the same nag:
 *
 * - Days 1–2: check-ins as usual, repeats and all.
 * - Day 3: one push about something of theirs from a week ago ("usual"), or the tip when there's none.
 * - Day 4: the tip (a plain check-in when day 3 already gave it).
 * - Day 6: whether Alfred checks in too often.
 * - Day 14: a last note, then quiet until they come back.
 * - Days 5 and 7–13: one plain check-in.
 *
 * From day 3 there's one push a day at most, at their latest check-in outside
 * quiet hours, with no repeats. A day counts once the whole local day passed
 * with no log, no message to Alfred and no check-in answer.
 */
export type LadderStep = "usual" | "tip" | "control" | "last" | "plain";
export type Ladder = { kind: "normal" } | { kind: "step"; step: LadderStep } | { kind: "quiet" };

export const LADDER_FROM_DAY = 3;
export const LAST_NOTE_DAY = 14;

/** Whole local days from their last active day to today: 0 when they were active today. */
export function quietDays(today: string, lastActive: string): number {
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lastActive}T00:00:00Z`)) / 86_400_000));
}

/** `usualOnDay3` is whether day 3 had a spend of theirs to bring up; when it didn't, day 3 gave the tip. */
export function ladderFor(days: number, usualOnDay3 = true): Ladder {
  if (days < LADDER_FROM_DAY) return { kind: "normal" };
  if (days > LAST_NOTE_DAY) return { kind: "quiet" };
  if (days === 3) return { kind: "step", step: "usual" };
  if (days === 4) return { kind: "step", step: usualOnDay3 ? "tip" : "plain" };
  if (days === 6) return { kind: "step", step: "control" };
  if (days === LAST_NOTE_DAY) return { kind: "step", step: "last" };
  return { kind: "step", step: "plain" };
}

/** Quiet hours, local: 10 PM to 7 AM. Nothing from the ladder goes out then. */
export const QUIET_HOURS = { from: 22 * 60, to: 7 * 60 };
export const inQuietHours = (minute: number) => minute >= QUIET_HOURS.from || minute < QUIET_HOURS.to;

/** The check-in the ladder rides on: their latest enabled one outside quiet hours. */
export function ladderSlot(slots: readonly { slot: ReminderKind; enabled: boolean; minute: number }[]): { slot: ReminderKind; minute: number } | null {
  const fits = slots.filter((slot) => slot.enabled && !inQuietHours(slot.minute)).sort((a, b) => b.minute - a.minute)[0];
  return fits ? { slot: fits.slot, minute: fits.minute } : null;
}

/** "GHS 96", "GHS 1,240", "GHS 12.50": the code, then the amount. */
export function codeMoney(minor: number, currency: string): string {
  const whole = Math.trunc(Math.abs(minor) / 100), cents = Math.abs(minor) % 100;
  return `${minor < 0 ? "-" : ""}${currency} ${whole.toLocaleString("en-US")}${cents ? `.${String(cents).padStart(2, "0")}` : ""}`;
}

/** The amount as typed in a chat message: "96", "12.50". */
const typedAmount = (minor: number) => (minor % 100 ? (minor / 100).toFixed(2) : String(minor / 100));

/** What to send to Alfred to log this again: "Chop Bar 96", with the code when it's not their own currency. */
export function logAgainText(description: string, minor: number, currency: string, ownCurrency: string): string {
  return `${description.trim()} ${currency === ownCurrency ? "" : `${currency} `}${typedAmount(minor)}`;
}

/**
 * Opens chat and sends this to Alfred once, even with a conversation already
 * there. It goes through chat like anything they type, so it gets a Confirm card.
 */
export const logAgainHref = (say: string) => `/chat?tap=1&say=${encodeURIComponent(say)}`;

const WEEKDAYS =["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** A spend from the same weekday a week before. */
export type UsualSpend = { description: string; minor: number; currency: string };

export type LadderAction = { action: "again" | "nothing" | "later" | "fewer" | "time" | "keep" | "quiet" | "log"; title: string };
export type LadderPush = { title: string; body: string; actions: LadderAction[]; say?: string };

const NOTHING: LadderAction = { action: "nothing", title: "Nothing today" };

const TIP: LadderPush = {
  title: "A quicker way to log",
  body: "Say “bolt 30 yesterday” and I’ll put it on the right day.",
  actions: [NOTHING, { action: "later", title: "Later" }],
};

const SLOT_TITLES: Record<ReminderKind, string> = { morning: "Morning check-in", commute: "Afternoon check-in", evening: "Evening check-in" };

/** The day's one push. Day 3 without a spend from a week ago gives the tip instead. */
export function ladderPush(step: LadderStep, input: { today: string; slot: ReminderKind; name: string; ownCurrency: string; usual: UsualSpend | null }): LadderPush {
  if (step === "usual") {
    if (!input.usual) return TIP;
    const day = weekdayOf(input.today);
    const money = codeMoney(input.usual.minor, input.usual.currency);
    const description = input.usual.description.trim().slice(0, 40);
    return {
      title: `Same as last ${day}?`,
      body: `Last ${day} you spent ${money} at ${description}.`,
      actions: [{ action: "again", title: `Log ${money} again` }, NOTHING],
      say: logAgainText(description, input.usual.minor, input.usual.currency, input.ownCurrency),
    };
  }
  if (step === "tip") return TIP;
  if (step === "control") {
    return {
      title: "Am I checking in too often?",
      body: "I can come by less, or at a better time for you.",
      actions: [{ action: "fewer", title: "Fewer check-ins" }, { action: "time", title: "Different time" }],
    };
  }
  if (step === "last") {
    return {
      title: "I’ll go quiet for now",
      body: "Whenever you’re ready, just tell me what you spent. Your budgets will be right here.",
      actions: [{ action: "keep", title: "Keep checking in" }, { action: "quiet", title: "Go quiet" }],
    };
  }
  return { title: SLOT_TITLES[input.slot], body: reminderText(input.slot, input.name), actions: [{ action: "log", title: "Log spending" }, NOTHING] };
}

/** The date whose spend day 3 brings up: the same weekday, a week before. */
export const usualSpendDate = (today: string) => addDays(today, -7);

/* ------------------------------------------------------------------------------------------------
 * "Usually around now": the takeover's chips, from their own spends near this check-in's time.
 * ---------------------------------------------------------------------------------------------- */

/** Spends logged within two hours either side of the check-in count. */
export const AROUND_MINUTES = 120;
/** Looking back this far. */
export const USUAL_LOOKBACK_DAYS = 45;
/** A spend has to have come up at least this often to be "usual". */
const USUAL_MIN_TIMES = 2;

export type PastSpend = { description: string; minor: number; currency: string; category: string; type: string; minute: number; date: string };
export type LikelySpend = { label: string; say: string };

/** Up to three, most often first, then the most recent. Savings and Investment are never spending, so never here. */
export function likelySpends(spends: readonly PastSpend[], slotMinute: number, ownCurrency: string): LikelySpend[] {
  const groups = new Map<string, { spend: PastSpend; times: number; last: string }>();
  for (const spend of spends) {
    if (spend.type !== "expense" || spend.category === "Savings" || spend.category === "Investment") continue;
    if (Math.abs(spend.minute - slotMinute) > AROUND_MINUTES) continue;
    const description = spend.description.trim();
    if (!description) continue;
    const key = `${description.toLowerCase()}|${spend.minor}|${spend.currency}`;
    const group = groups.get(key);
    if (group) {
      group.times += 1;
      if (spend.date > group.last) group.last = spend.date;
    } else groups.set(key, { spend: { ...spend, description }, times: 1, last: spend.date });
  }
  return [...groups.values()]
    .filter((group) => group.times >= USUAL_MIN_TIMES)
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last))
    .slice(0, 3)
    .map(({ spend }) => ({
      label: `${spend.description.slice(0, 24)} · ${codeMoney(spend.minor, spend.currency)}`,
      say: logAgainText(spend.description.slice(0, 40), spend.minor, spend.currency, ownCurrency),
    }));
}

/* ------------------------------------------------------------------------------------------------
 * "Fewer check-ins"
 * ---------------------------------------------------------------------------------------------- */

export type CheckinPlan = {
  strength: "gentle" | "persistent" | "wont_let_go";
  slots: { slot: ReminderKind; enabled: boolean; minute: number }[];
};

const IN_THE: Record<ReminderKind, string> = { morning: "in the morning", commute: "in the afternoon", evening: "in the evening" };

/**
 * The smallest change that means fewer check-ins:
 * - more than one check-in on: keep only the latest (usually the evening one);
 * - one check-in that repeats: make it Gentle, so it comes once with no repeats;
 * - already one Gentle check-in: nothing left to cut, so nothing changes.
 */
export function fewerCheckins(plan: CheckinPlan): { plan: CheckinPlan; text: string } {
  const on = plan.slots.filter((slot) => slot.enabled).sort((a, b) => b.minute - a.minute);
  if (on.length > 1) {
    const keep = on[0];
    return {
      plan: { ...plan, slots: plan.slots.map((slot) => ({ ...slot, enabled: slot.slot === keep.slot })) },
      text: `Okay, I’ll only check in ${IN_THE[keep.slot]} now.`,
    };
  }
  if (on.length === 1 && plan.strength !== "gentle") {
    return { plan: { ...plan, strength: "gentle" }, text: `Okay, I’ll check in once ${IN_THE[on[0].slot]}, with no repeats.` };
  }
  const only = on[0];
  return { plan, text: only ? `You’re down to one check-in a day already, ${IN_THE[only.slot]}.` : "Check-ins are off already." };
}

/** "Yes, start Monday": one Gentle check-in, in the evening. */
export function freshStart(plan: CheckinPlan): CheckinPlan {
  return { strength: "gentle", slots: plan.slots.map((slot) => ({ ...slot, enabled: slot.slot === "evening" })) };
}

/* ------------------------------------------------------------------------------------------------
 * The Sunday letter
 * ---------------------------------------------------------------------------------------------- */

/** Sunday, 7 PM local. */
export const LETTER_MINUTE = 19 * 60;

export type WeekFacts = {
  /** The Sunday it goes out; the week is the Monday before to this Sunday. */
  sunday: string;
  currency: string;
  /** Payments logged this week. */
  logged: number;
  daysCheckedIn: number;
  /** This month's budgets in their currency, less what's spent; null with no budgets. */
  leftMinor: number | null;
  /** The next bill, from their bill schedules. */
  comingUp: { name: string; minor: number | null; currency: string; date: string } | null;
};

export type WeeklyLetterCard = { weekOf: string; title: string; rows: { label: string; value: string }[] };
export type WeeklyLetter = { intro: string; card: WeeklyLetterCard; followUp: string | null };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayMonth = (date: string) => {
  const [, month, day] = date.split("-").map(Number);
  return { day, month: MONTHS[month - 1] };
};

/** "7 to 13 December", or "30 November to 6 December" across a month. */
export function weekWords(monday: string, sunday: string): string {
  const from = dayMonth(monday), to = dayMonth(sunday);
  return from.month === to.month ? `${from.day} to ${to.day} ${to.month}` : `${from.day} ${from.month} to ${to.day} ${to.month}`;
}

/** "1 Jan" */
const shortDate = (date: string) => {
  const { day, month } = dayMonth(date);
  return `${day} ${month.slice(0, 3)}`;
};

const payments = (count: number) => `${count} ${count === 1 ? "payment" : "payments"}`;

export const FRESH_START_TEXT = "Want to start fresh tomorrow? I’ll check in once, in the evening.";

export function weeklyLetter(facts: WeekFacts): WeeklyLetter {
  const monday = addDays(facts.sunday, -6);
  const empty = facts.logged === 0;
  const range = weekWords(monday, facts.sunday);
  const intro = empty
    ? `Your week, ${range}. Nothing logged, and that’s okay. Here’s where things stand:`
    : `Your week, ${range}. You logged ${payments(facts.logged)}. Here’s where things stand:`;
  const { day, month } = dayMonth(monday);
  const rows: WeeklyLetterCard["rows"] = [
    { label: "Logged", value: empty ? "Nothing" : payments(facts.logged) },
    { label: "Days checked in", value: String(facts.daysCheckedIn) },
  ];
  if (facts.leftMinor !== null) rows.push({ label: "Left in your budgets", value: codeMoney(Math.max(0, facts.leftMinor), facts.currency) });
  if (facts.comingUp) {
    const bill = facts.comingUp;
    rows.push({ label: "Coming up", value: `${bill.name}${bill.minor !== null ? ` · ${codeMoney(bill.minor, bill.currency)}` : ""} on ${shortDate(bill.date)}` });
  }
  return {
    intro,
    card: { weekOf: `Week of ${day} ${month}`, title: empty ? "A quiet week" : "Your week", rows },
    followUp: empty ? FRESH_START_TEXT : null,
  };
}

/** The letter's push: the first line of the message. */
export const letterPushText = (letter: WeeklyLetter) => letter.intro.replace(/ Here’s where things stand:$/, "");

/**
 * Whether the letter's push goes out, keeping the ladder's one push a day: not
 * once they've gone quiet, not on a ladder day with its own step, and not when
 * the ladder already sent today's push.
 */
export function letterPushes(ladder: Ladder, ladderSentToday: boolean): boolean {
  if (ladder.kind === "quiet") return false;
  if (ladder.kind === "step") return ladder.step === "plain" && !ladderSentToday;
  return true;
}
