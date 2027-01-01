const MINUS = '−';

const grouped = (units: number) => String(units).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export function plain(minor: number): string {
  const cents = Math.round(Math.abs(minor));
  return `${grouped(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
}

export const typedMinor = (amount: string) => Math.round(Number(amount.replace(/,/g, '')) * 100);

export function signed(sign: '+' | '−', shown: string): string {
  return /[1-9]/.test(shown) ? `${sign}${shown}` : shown;
}

export function money(minor: number, currency: string): string {
  return minor < 0 ? signed(MINUS, `${currency} ${plain(minor)}`) : `${currency} ${plain(minor)}`;
}

/** Without the currency or empty cents, for where both are plain already. */
export const tidy = (minor: number) => plain(minor).replace(/\.00$/, '');

export const whole = (minor: number) => grouped(Math.round(Math.abs(minor) / 100));

const COMPACT = [
  { tenth: 10_000_000, suffix: 'M' },
  { tenth: 10_000_000_000, suffix: 'B' },
  { tenth: 10_000_000_000_000, suffix: 'T' },
] as const;

function compact(minor: number): string {
  const abs = Math.round(Math.abs(minor));
  for (let index = 0; index < COMPACT.length; index++) {
    const { tenth, suffix } = COMPACT[index];
    let whole = Math.floor(abs / tenth);
    let rest = abs - whole * tenth;
    if (rest < 0) { whole -= 1; rest += tenth; }
    if (rest >= tenth) { whole += 1; rest -= tenth; }
    const tenths = whole + (2 * rest >= tenth ? 1 : 0);
    if (tenths >= 10_000 && index < COMPACT.length - 1) continue;
    return `${Math.floor(tenths / 10)}${tenths % 10 ? `.${tenths % 10}` : ''}${suffix}`;
  }
  return '';
}

export function brief(minor: number, currency: string): string {
  if (Math.abs(minor) < 100_000_000) return money(minor, currency);
  return minor < 0 ? `${MINUS}${currency} ${compact(minor)}` : `${currency} ${compact(minor)}`;
}

export const wholeBrief = (minor: number) => (Math.abs(minor) < 100_000_000 ? whole(minor) : compact(minor));

export function figure(minor: number): { number: string; cents: string } {
  if (Math.abs(minor) >= 100_000_000_000) return { number: compact(minor), cents: '' };
  if (Math.abs(minor) >= 100_000_000) return { number: whole(minor), cents: '' };
  const shown = plain(minor);
  return { number: shown.slice(0, -3), cents: shown.slice(-3) };
}

export function usedShare(spentMinor: number, budgetMinor: number): string {
  const share = budgetMinor > 0 ? Math.round((spentMinor / budgetMinor) * 100) : 100;
  return share > 999 ? '999%+' : `${share}%`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function shortDate(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  return `${DAYS[day.getUTCDay()]} ${day.getUTCDate()} ${SHORT_MONTHS[day.getUTCMonth()]}`;
}

export function dayName(date: string, today: string): string {
  if (date === today) return 'Today';
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (date === yesterday.toISOString().slice(0, 10)) return 'Yesterday';
  return shortDate(date);
}
