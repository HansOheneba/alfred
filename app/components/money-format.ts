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

/** The number alone for a big figure in a tight spot: "1,480.00" below a million, "100M" or "5B" from there. */
export const plainBrief = (minor: number) => (Math.abs(minor) < 100_000_000 ? plain(minor) : compactNumber(minor));

/** Whole units in a tight spot: "9,800" below a million, "25.8M" from there. */
export const wholeBrief = (minor: number) => (Math.abs(minor) < 100_000_000 ? whole(minor) : compactNumber(minor));

const compactNumber = (minor: number) => (Math.abs(minor) / 100).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });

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

/** "GHS 1,480.00", or "GHS 10M" once an amount reaches a million, for cards too narrow for every digit. */
export function brief(minor: number, currency: string): string {
  if (Math.abs(minor) < 100_000_000) return money(minor, currency);
  const shown = (Math.abs(minor) / 100).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
  return minor < 0 ? `−${currency} ${shown}` : `${currency} ${shown}`;
}

/** How much of a budget is used, "45%", topping out at "999%+" so a card can always hold it. */
export function usedShare(spentMinor: number, budgetMinor: number): string {
  const share = budgetMinor > 0 ? Math.round((spentMinor / budgetMinor) * 100) : 100;
  return share > 999 ? "999%+" : `${share}%`;
}
