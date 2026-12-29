/** Round steps covering zero and every value, about four of them. */
export function axisTicks(values: number[]): number[] {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = (high - low) / 4 || 1;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((times) => times * size).find((candidate) => candidate >= rough) ?? rough;
  const first = Math.floor(low / step);
  return Array.from({ length: Math.ceil(high / step) - first + 1 }, (_, index) => (first + index) * step);
}

/** 1200 as 1.2k. */
export function axisLabel(value: number): string {
  const size = Math.abs(value);
  if (size >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
  if (size >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(value));
}

/** `from` and `to` are shares of the whole ring, clockwise from the top. */
export function slicePath(from: number, to: number, { middle, inner, outer }: { middle: number; inner: number; outer: number }): string {
  // An SVG arc that starts and ends on one point draws nothing.
  const end = Math.min(to, from + 0.9999);
  const point = (share: number, radius: number) => {
    const angle = share * 2 * Math.PI;
    return `${(middle + radius * Math.sin(angle)).toFixed(2)} ${(middle - radius * Math.cos(angle)).toFixed(2)}`;
  };
  const large = end - from > 0.5 ? 1 : 0;
  return `M${point(from, outer)} A${outer} ${outer} 0 ${large} 1 ${point(end, outer)} L${point(end, inner)} A${inner} ${inner} 0 ${large} 0 ${point(from, inner)} Z`;
}

/** Until this many days of the month have spending there is nothing to compare, so every day stays a mark on one line. */
const DAYS_TO_RISE = 3;
/** Days this close to the biggest one are drawn in full colour. */
const TALL = 0.6;

export type DayMark = { day: number; logged: boolean; height: number; tall: boolean };

/** `height` is a share of the biggest day's spending, and 0 is a mark on the line. */
export function monthMarks(month: string, totals: readonly { date: string; spent: number; income: number }[]): { shape: 'empty' | 'flat' | 'bars'; days: DayMark[] } {
  const [year, index] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const logged = new Map(totals.filter((item) => item.date.startsWith(month) && (item.spent > 0 || item.income > 0)).map((item) => [Number(item.date.slice(8, 10)), item.spent]));
  const spending = [...logged.values()].filter((spent) => spent > 0);
  const shape = !logged.size ? 'empty' : spending.length < DAYS_TO_RISE ? 'flat' : 'bars';
  const most = Math.max(1, ...spending);
  const days = Array.from({ length: count }, (_, at) => {
    const height = shape === 'bars' ? (logged.get(at + 1) ?? 0) / most : 0;
    return { day: at + 1, logged: logged.has(at + 1), height, tall: height >= TALL };
  });
  return { shape, days };
}
