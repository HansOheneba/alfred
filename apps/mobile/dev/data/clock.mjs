import { createHash } from 'node:crypto';

/** Everyone's pictures show the same moment: a Saturday near the end of a full month. MOCK_NOW moves it. */
export const START = Date.parse(process.env.MOCK_NOW ?? '2026-12-26T18:40:00Z');
export const SCENARIOS = ['full', 'empty', 'first-day', 'problem', 'error', 'goal', 'badge', 'badges', 'banner', 'nothing', 'one-step', 'income', 'off', 'broken'];

const booted = Date.now();
const DAY = 86_400_000;
export const now = () => START + Date.now() - booted;
export const TODAY = new Date(START).toISOString().slice(0, 10);
export const MONTH = TODAY.slice(0, 7);

export const dateOf = (back = 0) => new Date(START - back * DAY).toISOString().slice(0, 10);
export const at = (back, time) => `${dateOf(back)}T${time}:00.000Z`;
export const spoken = (back = 0) => new Date(START - back * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const isNew = (scenario) => scenario === 'empty' || scenario === 'first-day' || scenario === 'one-step' || scenario === 'income';

/** The same id for the same name every time, so links and pictures repeat. */
export function idOf(name) {
  const hex = createHash('sha256').update(name).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
