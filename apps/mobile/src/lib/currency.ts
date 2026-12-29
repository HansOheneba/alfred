import { findCurrencies, nameOf } from './onboarding-currencies';

export const CURRENCIES = ['GHS', 'USD', 'EUR', 'GBP', 'NGN', 'KES', 'ZAR', 'CAD'];

export const CURRENCY_CHANGE_NOTE = "Your payments, budgets, goals, bills and loans will be converted at today's rate.";

export const currencyName = nameOf;

export const capitalised = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export function flagFor(code: string): string | null {
  if (!/^[A-Z]{3}$/.test(code) || code.startsWith('X')) return null;
  return String.fromCodePoint(...[...code.slice(0, 2)].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

const SEARCH_LIMIT = 8;

export function currencyChoices(search: string, current: string): string[] {
  if (!search.trim()) return [...new Set([current, ...CURRENCIES])];
  return findCurrencies(search).map(({ code }) => code).slice(0, SEARCH_LIMIT);
}
