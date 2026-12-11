/** The arithmetic behind a drawn chart, in whole units of money. */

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

/** 1200 as 1.2k on an axis, where space is short. */
export function axisLabel(value: number): string {
  const size = Math.abs(value);
  if (size >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
  if (size >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(value));
}

/** One slice of a ring, as an SVG path: `from` and `to` are shares of the whole, clockwise from the top. */
export function slicePath(from: number, to: number, { middle, inner, outer }: { middle: number; inner: number; outer: number }): string {
  // A slice that is the whole ring would start and end on one point and draw nothing.
  const end = Math.min(to, from + 0.9999);
  const point = (share: number, radius: number) => {
    const angle = share * 2 * Math.PI;
    return `${(middle + radius * Math.sin(angle)).toFixed(2)} ${(middle - radius * Math.cos(angle)).toFixed(2)}`;
  };
  const large = end - from > 0.5 ? 1 : 0;
  return `M${point(from, outer)} A${outer} ${outer} 0 ${large} 1 ${point(end, outer)} L${point(end, inner)} A${inner} ${inner} 0 ${large} 0 ${point(from, inner)} Z`;
}
