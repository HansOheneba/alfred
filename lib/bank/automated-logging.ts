/**
 * Where the iPhone Shortcut stands for one person, read from public.ingest_tokens:
 * no row is not set up, a row the shortcut has used is on, and a row it hasn't
 * used yet (just made, or unlinked) is not linked. `lastText` is when the latest
 * payment text arrived through the shortcut, if one ever has. `problem` is what went wrong since the phone
 * last got a text through (see automationHealth), so Settings can say how to fix it.
 */
export type AutomatedLogging =
  | { status: "not_set_up" }
  | { status: "on" | "not_linked"; lastText: string | null; problem?: "old_key" | "no_text" | null };

export const AUTOMATED_LOGGING_STATUS: Record<AutomatedLogging["status"], string> = { on: "On", not_linked: "Not linked", not_set_up: "Not set up" };

const day = (at: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const dayNumber = (key: string) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))) / 86_400_000;

/** "Today, 10:56", "Yesterday, 21:03", "Monday, 08:14" within the week, then "28 Nov, 08:14". 24-hour, in the person's time zone. */
export function lastTextLabel(at: string, now: Date, timeZone: string): string {
  const when = new Date(at);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(when);
  const days = dayNumber(day(now, timeZone)) - dayNumber(day(when, timeZone));
  const date = days === 0 ? "Today"
    : days === 1 ? "Yesterday"
    : days > 1 && days < 7 ? new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long" }).format(when)
    : new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", ...(day(when, timeZone).slice(0, 4) === day(now, timeZone).slice(0, 4) ? {} : { year: "numeric" }) }).format(when);
  return `${date}, ${time}`;
}
