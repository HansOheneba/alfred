export type UpdateIcon = 'sparkle' | 'chat' | 'budgets' | 'bell' | 'bolt' | 'wallet' | 'coins' | 'piggy-bank' | 'chart-up' | 'lock' | 'phone' | 'sliders';
export type Update = { icon: string; heading: string; line: string };
export type Post = { id: string; postedAt: string; updates: Update[] };

const SYMBOLS = {
  sparkle: 'sparkles',
  chat: 'text.bubble',
  budgets: 'chart.pie',
  bell: 'bell',
  bolt: 'bolt',
  wallet: 'wallet.bifold',
  coins: 'banknote',
  'piggy-bank': 'tray.and.arrow.down',
  'chart-up': 'chart.line.uptrend.xyaxis',
  lock: 'lock',
  phone: 'iphone',
  sliders: 'slider.horizontal.3',
} as const satisfies Record<UpdateIcon, string>;

/** An icon added on the server later shows as a sparkle. */
export const updateSymbol = (icon: string) => (Object.hasOwn(SYMBOLS, icon) ? SYMBOLS[icon as UpdateIcon] : SYMBOLS.sparkle);

export function readPosts(body: unknown): Post[] | null {
  const posts = (body as { ok?: boolean; posts?: Post[] } | null)?.posts;
  return Array.isArray(posts) ? posts.filter((post) => post.updates?.length) : null;
}

export function postDate(postedAt: string, now: Date): string {
  const at = new Date(postedAt);
  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
