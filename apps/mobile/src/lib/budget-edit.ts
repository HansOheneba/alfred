import { plain, typedMinor, whole } from './money';
import { shiftMonth, type Overview } from './overview-view';

const NO_DECIMALS = new Set('BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(' '));
export const decimalsFor = (currency: string): 0 | 2 => (NO_DECIMALS.has(currency) ? 0 : 2);

export type PadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'delete' | 'clear';
const MOST_DIGITS = 12;

export function pressKey(amount: string, key: PadKey, decimals: 0 | 2): string {
  if (key === 'clear') return '';
  if (key === 'delete') return amount === '0.' ? '' : amount.slice(0, -1);
  const [units, cents] = amount.split('.');
  if (key === '.') return decimals === 0 || cents !== undefined ? amount : `${units || '0'}.`;
  if (cents !== undefined) return cents.length < decimals ? amount + key : amount;
  if (units === '' || units === '0') return key;
  return units.length < MOST_DIGITS ? amount + key : amount;
}

export function shownAmount(amount: string): string {
  const [units, cents] = amount.split('.');
  const grouped = (units || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return cents === undefined ? grouped : `${grouped}.${cents}`;
}

export const amountReady = (amount: string) => typedMinor(amount) > 0;

const PER_DOLLAR: [number, string][] = [
  [1, 'USD EUR GBP CHF CAD AUD NZD SGD PLN AED SAR QAR BRL MYR ILS KWD BHD OMR JOD BGN RON PEN GEL BND FJD BBD BSD BMD KYD XCD AZN TND LYD'],
  [100, 'INR KES JPY PHP RUB PKR BDT LKR NPR DZD ISK ALL RSD MKD KGS AFN DOP JMD CVE HTG VUV MZN LRD YER KZT AMD CRC GYD ZWL XPF DJF KMF SDG AOA'],
  [1000, 'NGN XOF XAF KRW TZS RWF MWK CLP HUF ARS COP IQD MMK KHR MNT BIF CDF SOS MGA PYG UGX SYP'],
];
const perDollar = (currency: string) => PER_DOLLAR.find(([, codes]) => codes.split(' ').includes(currency))?.[0] ?? 10;

const ROUND = [1, 2, 5];
const roundNumber = (index: number) => ROUND[index % 3] * 10 ** Math.floor(index / 3);

function stepsFrom(minor: number): number[] {
  const units = minor / 100;
  const away = (index: number) => Math.abs(Math.log(roundNumber(index) / (units / 20)));
  let near = 0;
  while (away(near + 1) < away(near)) near += 1;
  const step = roundNumber([near, near + 1, near - 1].find((index) => index >= 0 && units % roundNumber(index) === 0) ?? near);
  const start = Math.max(1, Math.round(units / step)) * step;
  return [0, 1, 2, 3].map((by) => start + by * step);
}

function roundNumbersNear(units: number): number[] {
  let index = 2;
  while (roundNumber(index + 1) <= units) index += 1;
  return [index - 2, index - 1, index, index + 1].map(roundNumber);
}

type Spending = Pick<Overview, 'today' | 'currency' | 'monthCategories'>;
const USUAL_MONTHS = 3;

function usualSpending(spending: Spending): Map<string, number> {
  const now = spending.today.slice(0, 7);
  const past = new Map<string, number[]>();
  for (let back = 1; back <= USUAL_MONTHS; back++) {
    for (const { category, minor } of spending.monthCategories[shiftMonth(now, -back)] ?? []) {
      if (minor > 0) past.set(category, [...(past.get(category) ?? []), minor]);
    }
  }
  const usual = new Map([...past].map(([category, all]) => [category, all.reduce((sum, minor) => sum + minor, 0) / all.length]));
  for (const { category, minor } of spending.monthCategories[now] ?? []) usual.set(category, Math.max(minor, usual.get(category) ?? 0));
  return usual;
}

/**
 * Four whole amounts to tap. Changing a limit steps up from it, and a new one from what they usually spend on that
 * category. Without any, it's round numbers the size of their other categories, or of their currency.
 */
export function quickAmounts(spending: Spending, { category, fromMinor }: { category: string; fromMinor: number }): number[] {
  if (fromMinor > 0) return stepsFrom(fromMinor);
  const usual = usualSpending(spending);
  const own = usual.get(category) ?? 0;
  if (own > 0) return stepsFrom(own);
  const sizes = [...usual.values()].filter((minor) => minor > 0).sort((a, b) => a - b);
  return roundNumbersNear(sizes.length ? sizes[Math.floor((sizes.length - 1) / 2)] / 100 : 50 * perDollar(spending.currency));
}

export const startAmount = (start: { budgetMinor: number } | { offerMinor: number } | null) =>
  start === null ? '' : 'budgetMinor' in start ? plain(start.budgetMinor).replace(/,|\.00$/g, '') : String(Math.round(start.offerMinor / 100));

export const offerText = (category: string, minor: number, currency: string) =>
  `You spend about ${currency} ${whole(minor)} a month on ${category}. Make that your budget?`;

export const offerAmount = (minor: number) => (minor / 100).toFixed(2);
