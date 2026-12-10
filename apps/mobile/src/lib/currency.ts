/** Currency names and the Settings list, copied from the web app's Settings and pinned to it by tests/mobile-edits.test.ts. */

/** Listed before any search; any other is a search away. */
export const CURRENCIES = ['GHS', 'USD', 'EUR', 'GBP', 'NGN', 'KES', 'ZAR', 'CAD'];

/** Said before a currency change, as chat says it. */
export const CURRENCY_CHANGE_NOTE = "Your payments, budgets, goals, bills and loans will be converted at today's rate.";

const OWN_NAMES: Record<string, string> = { GHS: 'Ghana cedi', USD: 'US dollar', NGN: 'Nigerian naira', KES: 'Kenyan shilling', GBP: 'British pound', EUR: 'Euro' };

export function currencyName(code: string): string {
  if (OWN_NAMES[code]) return OWN_NAMES[code];
  let name = code;
  try {
    name = new Intl.DisplayNames(['en'], { type: 'currency' }).of(code) ?? code;
  } catch {
    // An engine without currency names shows the code.
  }
  const words = name.split(' ');
  if (words.length > 1 && /^[A-Z][a-z]+$/.test(words[words.length - 1])) words[words.length - 1] = words[words.length - 1].toLowerCase();
  return words.join(' ');
}

export const capitalised = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** The flag of the country a currency belongs to; shared currencies such as XOF have none. */
export function flagFor(code: string): string | null {
  if (!/^[A-Z]{3}$/.test(code) || code.startsWith('X')) return null;
  return String.fromCodePoint(...[...code.slice(0, 2)].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

/** Every currency the engine knows, or the usual few on one that lists none. */
const allCurrencies = (): readonly string[] => (typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : CURRENCIES);

const SEARCH_LIMIT = 8;

/** With no search, the one they have and the usual few; with one, the currencies whose code or name has it. */
export function currencyChoices(search: string, current: string): string[] {
  const term = search.trim().toLowerCase();
  if (!term) return [...new Set([current, ...CURRENCIES])];
  return allCurrencies().filter((code) => code.toLowerCase().includes(term) || currencyName(code).toLowerCase().includes(term)).slice(0, SEARCH_LIMIT);
}
