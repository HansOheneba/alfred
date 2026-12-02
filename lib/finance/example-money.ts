/**
 * Example amounts for copy ("Spent 40 zł on lunch"), in the person's own
 * currency and written the way that currency is usually written. Nothing in
 * chat copy should assume a country.
 */

/** Roughly what a lunch costs, in whole units. */
const LUNCH: Record<string, number> = {
  USD: 12, EUR: 12, GBP: 10, CHF: 20, CAD: 15, AUD: 18, NZD: 18, SGD: 10, HKD: 60, JPY: 1000, KRW: 10000, CNY: 40,
  INR: 300, PKR: 800, BDT: 300, LKR: 1500, IDR: 50000, PHP: 250, VND: 60000, THB: 150, MYR: 20, TWD: 150,
  PLN: 40, CZK: 200, HUF: 3000, RON: 40, SEK: 120, NOK: 150, DKK: 100, ISK: 2500, TRY: 300, UAH: 250, RUB: 600,
  BRL: 40, MXN: 150, ARS: 10000, CLP: 8000, COP: 25000, PEN: 30,
  ZAR: 100, NGN: 3000, GHS: 50, KES: 500, UGX: 15000, TZS: 10000, RWF: 4000, ETB: 300, EGP: 200, MAD: 70, XOF: 2500, XAF: 2500,
  AED: 40, SAR: 40, QAR: 40, ILS: 50,
};
/** When a currency isn't in the table: a small whole number reads fine almost anywhere. */
const DEFAULT_LUNCH = 20;

/** A place that writes the currency the way its own people do: "40 zł", "GH₵50", "$12". */
const LOCALE: Record<string, string> = {
  USD: "en-US", EUR: "en-IE", GBP: "en-GB", CAD: "en-CA", AUD: "en-AU", NZD: "en-NZ", SGD: "en-SG", HKD: "en-HK", JPY: "ja-JP", INR: "en-IN",
  PLN: "pl-PL", CZK: "cs-CZ", HUF: "hu-HU", SEK: "sv-SE", NOK: "nb-NO", DKK: "da-DK", CHF: "de-CH", TRY: "tr-TR", UAH: "uk-UA",
  BRL: "pt-BR", MXN: "es-MX", ZAR: "en-ZA", NGN: "en-NG", GHS: "en-GH", KES: "en-KE", UGX: "en-UG", TZS: "en-TZ", PHP: "en-PH",
};

/** An amount written in that currency's usual way, without decimals: "40 zł". Falls back to "PLN 40" style if the runtime can't. */
export function exampleAmount(units: number, currency: string): string {
  const code = currency.toUpperCase();
  try {
    return new Intl.NumberFormat(LOCALE[code] ?? "en", { style: "currency", currency: code, currencyDisplay: "narrowSymbol", maximumFractionDigits: 0, minimumFractionDigits: 0 })
      .format(units)
      // Some locales put a no-break space between number and symbol; a plain one is easier to type over.
      .replace(/[  ]/g, " ");
  } catch {
    return `${code} ${units.toLocaleString("en-US")}`;
  }
}

/** A typical small purchase in that currency, in whole units. */
export const lunchUnits = (currency: string) => LUNCH[currency.toUpperCase()] ?? DEFAULT_LUNCH;

/** What to type, shown in the empty message box: "e.g. 40 on lunch". Just the number, the way people type it. */
export const exampleHint = (currency: string) => `e.g. ${lunchUnits(currency).toLocaleString("en-US")} on lunch`;

/** "Spent 40 zł on lunch". */
export const exampleSpend = (currency: string) => `Spent ${exampleAmount(lunchUnits(currency), currency)} on lunch`;
