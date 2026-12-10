export const TEAM_TIME_ZONE = "Africa/Accra";

const day = new Intl.DateTimeFormat("en-GB", { timeZone: TEAM_TIME_ZONE, day: "numeric", month: "short" });
const time = new Intl.DateTimeFormat("en-GB", { timeZone: TEAM_TIME_ZONE, hour: "numeric", minute: "2-digit" });
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TEAM_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

export const shortDay = (iso: string) => day.format(new Date(iso));
export const clock = (iso: string) => time.format(new Date(iso));
export const dayKey = (iso: string | Date) => ymd.format(typeof iso === "string" ? new Date(iso) : iso);

export function dayName(iso: string, now: Date): string {
  const key = dayKey(iso);
  if (key === dayKey(now)) return "Today";
  if (key === dayKey(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return shortDay(iso);
}

export function listWhen(iso: string, now: Date): string {
  const name = dayName(iso, now);
  return name === "Today" ? clock(iso) : name;
}

export const fullWhen = (iso: string, now: Date) => `${dayName(iso, now)}, ${clock(iso)}`;

const time12 = new Intl.DateTimeFormat("en-US", { timeZone: TEAM_TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true });

export function sentWhen(iso: string, now: Date): string {
  const name = dayName(iso, now);
  return name === "Today" ? `Today, ${time12.format(new Date(iso))}` : name;
}
