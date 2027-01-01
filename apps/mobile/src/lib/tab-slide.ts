/** The bar's inner margin, on each side of the tabs. */
export const EDGE = 6;

/** Where a finger `x` points into the bar sits, counted in tabs: 0 is the middle of the first tab, 1 the middle of the second. */
export function placeAt(x: number, width: number, tabs: number): number {
  'worklet';
  const each = (width - EDGE * 2) / tabs;
  if (!(each > 0)) return 0;
  return Math.min(tabs - 1, Math.max(0, (x - EDGE) / each - 0.5));
}

/** How much of the pill is over a tab, from 0 to 1. */
export function covered(tab: number, place: number): number {
  'worklet';
  return Math.max(0, 1 - Math.abs(tab - place));
}

const MOST_STRETCH = 0.22;

/** How much wider the pill gets while it catches up with the finger. */
export function stretch(place: number, finger: number): number {
  'worklet';
  return Math.min(MOST_STRETCH, Math.abs(finger - place) * 0.3);
}
