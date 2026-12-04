/** The team reads times in Accra time, where Alfred's people are. */
export const TEAM_TIME_ZONE = "Africa/Accra";

const day = new Intl.DateTimeFormat("en-GB", { timeZone: TEAM_TIME_ZONE, day: "numeric", month: "short" });
const time = new Intl.DateTimeFormat("en-GB", { timeZone: TEAM_TIME_ZONE, hour: "numeric", minute: "2-digit" });
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TEAM_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** "2 Dec" */
export const shortDay = (iso: string) => day.format(new Date(iso));
/** "9:14" */
export const clock = (iso: string) => time.format(new Date(iso));
/** The calendar day in the team's time zone, "2026-12-02". */
export const dayKey = (iso: string | Date) => ymd.format(typeof iso === "string" ? new Date(iso) : iso);

/** "Today", "Yesterday" or "2 Dec". */
export function dayName(iso: string, now: Date): string {
  const key = dayKey(iso);
  if (key === dayKey(now)) return "Today";
  if (key === dayKey(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return shortDay(iso);
}

/** For a list: the time today, "Yesterday", or the day. */
export function listWhen(iso: string, now: Date): string {
  const name = dayName(iso, now);
  return name === "Today" ? clock(iso) : name;
}

/** For a detail line: "Today, 9:14" or "2 Dec, 9:14". */
export const fullWhen = (iso: string, now: Date) => `${dayName(iso, now)}, ${clock(iso)}`;

const time12 = new Intl.DateTimeFormat("en-US", { timeZone: TEAM_TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true });

/** For the Sent list: "Today, 9:12 AM", then "Yesterday" or "28 Nov". */
export function sentWhen(iso: string, now: Date): string {
  const name = dayName(iso, now);
  return name === "Today" ? `Today, ${time12.format(new Date(iso))}` : name;
}
