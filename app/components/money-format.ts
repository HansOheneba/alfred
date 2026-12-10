export function money(minor: number, currency: string): string {
  return minor < 0 ? signed("−", `${currency} ${plain(minor)}`) : `${currency} ${plain(minor)}`;
}

export function signed(sign: "+" | "−", shown: string): string {
  return /[1-9]/.test(shown) ? `${sign}${shown}` : shown;
}

export const markFor = (sign: "+" | "−", minor: number) => (/[1-9]/.test(plain(minor)) ? sign : "");

export const plain = (minor: number) => (Math.abs(minor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const plainBrief = (minor: number) => (Math.abs(minor) < 100_000_000 ? plain(minor) : compactNumber(minor));

export const wholeBrief = (minor: number) => (Math.abs(minor) < 100_000_000 ? whole(minor) : compactNumber(minor));

const compactNumber = (minor: number) => (Math.abs(minor) / 100).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });

export const whole = (minor: number) => Math.round(Math.abs(minor) / 100).toLocaleString("en-US");

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDate(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  return `${DAYS[day.getUTCDay()]} ${day.getUTCDate()} ${SHORT[day.getUTCMonth()]}`;
}

export function dayName(date: string, today: string): string {
  if (date === today) return "Today";
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (date === yesterday.toISOString().slice(0, 10)) return "Yesterday";
  return shortDate(date);
}

export function brief(minor: number, currency: string): string {
  if (Math.abs(minor) < 100_000_000) return money(minor, currency);
  const shown = (Math.abs(minor) / 100).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
  return minor < 0 ? `−${currency} ${shown}` : `${currency} ${shown}`;
}

export function usedShare(spentMinor: number, budgetMinor: number): string {
  const share = budgetMinor > 0 ? Math.round((spentMinor / budgetMinor) * 100) : 100;
  return share > 999 ? "999%+" : `${share}%`;
}
