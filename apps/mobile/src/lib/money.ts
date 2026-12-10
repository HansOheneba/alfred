/**
 * Money and dates as the web app writes them (app/components/money-format.ts), with no imports so the
 * root vitest suite can check both against the same inputs. Numbers are grouped by hand rather than
 * with toLocaleString, so the phone's JavaScript engine can't print them differently. Amounts are
 * integer minor units.
 */

const MINUS = '−';

const grouped = (units: number) => String(units).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** The number alone, "1,480.00". */
export function plain(minor: number): string {
  const cents = Math.round(Math.abs(minor));
  return `${grouped(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
}

/** A "+" or "−" before an amount as shown, left off when it shows as zero: "GHS 0.00", never "−GHS 0.00". */
export function signed(sign: '+' | '−', shown: string): string {
  return /[1-9]/.test(shown) ? `${sign}${shown}` : shown;
}

/** "GHS 1,480.00". Zero never gets a minus. */
export function money(minor: number, currency: string): string {
  return minor < 0 ? signed(MINUS, `${currency} ${plain(minor)}`) : `${currency} ${plain(minor)}`;
}

/** Whole units, "9,800", for summary tiles. */
export const whole = (minor: number) => grouped(Math.round(Math.abs(minor) / 100));

/** From a million up, in tenths of the unit: M, B, then T. Each is its size in minor units divided by ten. */
const COMPACT = [
  { tenth: 10_000_000, suffix: 'M' },
  { tenth: 10_000_000_000, suffix: 'B' },
  { tenth: 10_000_000_000_000, suffix: 'T' },
] as const;

/** "1.5M", "10M", "2.3B": one decimal at most, rounded half away from zero as Intl's compact notation does. */
function compact(minor: number): string {
  const abs = Math.round(Math.abs(minor));
  for (let index = 0; index < COMPACT.length; index++) {
    const { tenth, suffix } = COMPACT[index];
    let whole = Math.floor(abs / tenth);
    let rest = abs - whole * tenth;
    if (rest < 0) { whole -= 1; rest += tenth; }
    if (rest >= tenth) { whole += 1; rest -= tenth; }
    const tenths = whole + (2 * rest >= tenth ? 1 : 0);
    // 999.95M rounds up to 1B, as Intl does; past T there's no bigger name.
    if (tenths >= 10_000 && index < COMPACT.length - 1) continue;
    return `${Math.floor(tenths / 10)}${tenths % 10 ? `.${tenths % 10}` : ''}${suffix}`;
  }
  return '';
}

/** "GHS 1,480.00", or "GHS 10M" once an amount reaches a million, for cards too narrow for every digit. */
export function brief(minor: number, currency: string): string {
  if (Math.abs(minor) < 100_000_000) return money(minor, currency);
  return minor < 0 ? `${MINUS}${currency} ${compact(minor)}` : `${currency} ${compact(minor)}`;
}

/** Whole units in a tight spot: "9,800" below a million, "25.8M" from there. */
export const wholeBrief = (minor: number) => (Math.abs(minor) < 100_000_000 ? whole(minor) : compact(minor));

/** A big figure with its pennies apart, "1,480" and ".00"; whole from a million, "1.2B" from a billion, as the web's HalfFigure. */
export function figure(minor: number): { number: string; cents: string } {
  if (Math.abs(minor) >= 100_000_000_000) return { number: compact(minor), cents: '' };
  if (Math.abs(minor) >= 100_000_000) return { number: whole(minor), cents: '' };
  const shown = plain(minor);
  return { number: shown.slice(0, -3), cents: shown.slice(-3) };
}

/** How much of a budget is used, "45%", topping out at "999%+" so a card can always hold it. */
export function usedShare(spentMinor: number, budgetMinor: number): string {
  const share = budgetMinor > 0 ? Math.round((spentMinor / budgetMinor) * 100) : 100;
  return share > 999 ? '999%+' : `${share}%`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Sat 28 Nov". */
export function shortDate(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  return `${DAYS[day.getUTCDay()]} ${day.getUTCDate()} ${SHORT_MONTHS[day.getUTCMonth()]}`;
}

/** "Today", "Yesterday", or "Thu 26 Nov". */
export function dayName(date: string, today: string): string {
  if (date === today) return 'Today';
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (date === yesterday.toISOString().slice(0, 10)) return 'Yesterday';
  return shortDate(date);
}
