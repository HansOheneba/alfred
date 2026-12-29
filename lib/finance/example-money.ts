
const LUNCH: Record<string, number> = {
  USD: 12, EUR: 12, GBP: 10, CHF: 20, CAD: 15, AUD: 18, NZD: 18, SGD: 10, HKD: 60, JPY: 1000, KRW: 10000, CNY: 40,
  INR: 300, PKR: 800, BDT: 300, LKR: 1500, IDR: 50000, PHP: 250, VND: 60000, THB: 150, MYR: 20, TWD: 150,
  PLN: 40, CZK: 200, HUF: 3000, RON: 40, SEK: 120, NOK: 150, DKK: 100, ISK: 2500, TRY: 300, UAH: 250, RUB: 600,
  BRL: 40, MXN: 150, ARS: 10000, CLP: 8000, COP: 25000, PEN: 30,
  ZAR: 100, NGN: 3000, GHS: 50, KES: 500, UGX: 15000, TZS: 10000, RWF: 4000, ETB: 300, EGP: 200, MAD: 70, XOF: 2500, XAF: 2500,
  AED: 40, SAR: 40, QAR: 40, ILS: 50,
};
const DEFAULT_LUNCH = 20;

const LOCALE: Record<string, string> = {
  USD: "en-US", EUR: "en-IE", GBP: "en-GB", CAD: "en-CA", AUD: "en-AU", NZD: "en-NZ", SGD: "en-SG", HKD: "en-HK", JPY: "ja-JP", INR: "en-IN",
  PLN: "pl-PL", CZK: "cs-CZ", HUF: "hu-HU", SEK: "sv-SE", NOK: "nb-NO", DKK: "da-DK", CHF: "de-CH", TRY: "tr-TR", UAH: "uk-UA",
  BRL: "pt-BR", MXN: "es-MX", ZAR: "en-ZA", NGN: "en-NG", GHS: "en-GH", KES: "en-KE", UGX: "en-UG", TZS: "en-TZ", PHP: "en-PH",
};

export function exampleAmount(units: number, currency: string): string {
  const code = currency.toUpperCase();
  try {
    return new Intl.NumberFormat(LOCALE[code] ?? "en", { style: "currency", currency: code, currencyDisplay: "narrowSymbol", maximumFractionDigits: 0, minimumFractionDigits: 0 })
      .format(units)
      .replace(/[  ]/g, " ");
  } catch {
    return `${code} ${units.toLocaleString("en-US")}`;
  }
}

export const lunchUnits = (currency: string) => LUNCH[currency.toUpperCase()] ?? DEFAULT_LUNCH;

export const exampleHint = (currency: string) => `e.g. ${lunchUnits(currency).toLocaleString("en-US")} on lunch`;

export const exampleSpend = (currency: string) => `Spent ${exampleAmount(lunchUnits(currency), currency)} on lunch`;
