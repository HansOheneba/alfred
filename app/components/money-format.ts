/** "GHS 1,480.00", the way the redesign writes money. Zero never gets a minus. */
export function money(minor: number, currency: string): string {
  return minor < 0 ? signed("−", `${currency} ${plain(minor)}`) : `${currency} ${plain(minor)}`;
}

/** A "+" or "−" before an amount as shown, left off when it shows as zero: "GHS 0.00", never "−GHS 0.00". */
export function signed(sign: "+" | "−", shown: string): string {
  return /[1-9]/.test(shown) ? `${sign}${shown}` : shown;
}

/** The sign alone, for layouts that set it apart from the number: "" when the amount shows as zero. */
export const markFor = (sign: "+" | "−", minor: number) => (/[1-9]/.test(plain(minor)) ? sign : "");

/** The number alone, "1,480.00". */
export const plain = (minor: number) => (Math.abs(minor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whole units, "9,800", for summary tiles. */
export const whole = (minor: number) => Math.round(Math.abs(minor) / 100).toLocaleString("en-US");

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sat 28 Nov". */
export function shortDate(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  return `${DAYS[day.getUTCDay()]} ${day.getUTCDate()} ${SHORT[day.getUTCMonth()]}`;
}

/** "Today", "Yesterday", or "Thu 26 Nov". */
export function dayName(date: string, today: string): string {
  if (date === today) return "Today";
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (date === yesterday.toISOString().slice(0, 10)) return "Yesterday";
  return shortDate(date);
}
