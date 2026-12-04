/**
 * The currencies to offer first in onboarding, from the country the visitor's connection
 * comes from: that country's own money, then what its neighbours use. Any other currency
 * is still a search away.
 */

/** Used when the country isn't known: the money the first people in Alfred use most. */
export const DEFAULT_CURRENCIES = ["USD", "GHS", "NGN"] as const;

/** Country (ISO 3166 alpha-2) → its own currency first, then nearby ones. */
const NEARBY: Record<string, string> = {
  // Africa
  DZ: "DZD MAD TND", AO: "AOA CDF NAD", BJ: "XOF NGN GHS", BW: "BWP ZAR NAD", BF: "XOF GHS NGN", BI: "BIF RWF TZS",
  CV: "CVE XOF GMD", CM: "XAF NGN CDF", CF: "XAF CDF SDG", TD: "XAF NGN SDG", KM: "KMF MGA TZS", CG: "XAF CDF AOA",
  CD: "CDF XAF AOA", CI: "XOF GHS LRD", DJ: "DJF ETB SOS", EG: "EGP SDG LYD", GQ: "XAF NGN STN", ER: "ERN ETB SDG",
  SZ: "SZL ZAR MZN", ET: "ETB KES DJF", GA: "XAF STN CDF", GM: "GMD XOF GNF", GH: "GHS XOF NGN", GN: "GNF XOF SLE",
  GW: "XOF GNF CVE", KE: "KES UGX TZS", LS: "LSL ZAR BWP", LR: "LRD XOF SLE", LY: "LYD TND EGP", MG: "MGA MUR KMF",
  MW: "MWK ZMW MZN", ML: "XOF GNF MRU", MR: "MRU XOF MAD", MU: "MUR MGA SCR", MA: "MAD DZD EUR", MZ: "MZN ZAR MWK",
  NA: "NAD ZAR BWP", NE: "XOF NGN DZD", NG: "NGN XOF GHS", RW: "RWF UGX TZS", ST: "STN XAF NGN", SN: "XOF GMD MRU",
  SC: "SCR MUR KES", SL: "SLE GNF LRD", SO: "SOS ETB KES", ZA: "ZAR BWP NAD", SS: "SSP SDG UGX", SD: "SDG EGP SSP",
  TZ: "TZS KES UGX", TG: "XOF GHS NGN", TN: "TND DZD LYD", UG: "UGX KES RWF", ZM: "ZMW MWK ZAR", ZW: "USD ZAR BWP",
  // Europe
  AL: "ALL EUR MKD", AD: "EUR GBP CHF", AT: "EUR CHF CZK", BY: "BYN RUB PLN", BE: "EUR GBP CHF", BA: "BAM EUR RSD",
  BG: "EUR RON TRY", HR: "EUR BAM RSD", CY: "EUR TRY GBP", CZ: "CZK EUR PLN", DK: "DKK EUR SEK", EE: "EUR SEK RUB",
  FI: "EUR SEK NOK", FR: "EUR GBP CHF", DE: "EUR CHF PLN", GI: "GIP GBP EUR", GR: "EUR ALL TRY", HU: "HUF EUR RON",
  IS: "ISK EUR NOK", IE: "EUR GBP USD", IT: "EUR CHF GBP", XK: "EUR RSD ALL", LV: "EUR SEK PLN", LI: "CHF EUR GBP",
  LT: "EUR PLN SEK", LU: "EUR CHF GBP", MT: "EUR GBP USD", MD: "MDL RON EUR", MC: "EUR CHF GBP", ME: "EUR RSD BAM",
  NL: "EUR GBP USD", MK: "MKD EUR ALL", NO: "NOK SEK EUR", PL: "PLN EUR CZK", PT: "EUR GBP BRL", RO: "RON EUR MDL",
  RU: "RUB KZT BYN", SM: "EUR CHF GBP", RS: "RSD EUR BAM", SK: "EUR CZK HUF", SI: "EUR HUF CHF", ES: "EUR GBP MAD",
  SE: "SEK NOK EUR", CH: "CHF EUR GBP", UA: "UAH EUR PLN", GB: "GBP EUR USD", VA: "EUR CHF GBP", GL: "DKK ISK CAD",
  // The Americas
  US: "USD CAD MXN", CA: "CAD USD MXN", MX: "MXN USD GTQ", GT: "GTQ MXN HNL", BZ: "BZD MXN GTQ", SV: "USD GTQ HNL",
  HN: "HNL GTQ NIO", NI: "NIO HNL CRC", CR: "CRC NIO USD", PA: "USD COP CRC", CU: "CUP USD MXN", JM: "JMD USD HTG",
  HT: "HTG DOP USD", DO: "DOP HTG USD", PR: "USD DOP XCD", VI: "USD XCD DOP", BS: "BSD USD CUP", BB: "BBD XCD TTD",
  TT: "TTD VES XCD", AG: "XCD USD TTD", DM: "XCD USD TTD", GD: "XCD TTD USD", KN: "XCD USD TTD", LC: "XCD BBD USD",
  VC: "XCD BBD USD", AI: "XCD USD TTD", MS: "XCD USD TTD", BM: "BMD USD CAD", KY: "KYD USD JMD", AW: "AWG USD COP",
  CO: "COP VES PEN", VE: "VES COP BRL", EC: "USD COP PEN", PE: "PEN USD BOB", BO: "BOB PEN BRL", BR: "BRL ARS PYG",
  PY: "PYG BRL ARS", UY: "UYU ARS BRL", AR: "ARS CLP BRL", CL: "CLP ARS PEN", GY: "GYD SRD BRL", SR: "SRD GYD BRL",
  // Asia
  AF: "AFN PKR IRR", AM: "AMD GEL IRR", AZ: "AZN GEL TRY", BH: "BHD SAR QAR", BD: "BDT INR MMK", BT: "BTN INR NPR",
  BN: "BND MYR SGD", KH: "KHR THB VND", CN: "CNY HKD KRW", GE: "GEL TRY AMD", HK: "HKD CNY MOP", IN: "INR NPR BDT",
  ID: "IDR MYR SGD", IR: "IRR TRY AED", IQ: "IQD IRR SAR", IL: "ILS JOD EGP", JP: "JPY KRW CNY", JO: "JOD SAR ILS",
  KZ: "KZT RUB UZS", KW: "KWD SAR IQD", KG: "KGS KZT UZS", LA: "LAK THB VND", LB: "LBP USD SYP", MO: "MOP HKD CNY",
  MY: "MYR SGD IDR", MV: "MVR LKR INR", MN: "MNT CNY RUB", MM: "MMK THB BDT", NP: "NPR INR CNY", OM: "OMR AED SAR",
  PK: "PKR INR AFN", PS: "ILS JOD EGP", PH: "PHP MYR IDR", QA: "QAR SAR AED", SA: "SAR AED KWD", SG: "SGD MYR IDR",
  KR: "KRW JPY CNY", LK: "LKR INR MVR", SY: "SYP LBP TRY", TW: "TWD JPY HKD", TJ: "TJS UZS KGS", TH: "THB MYR LAK",
  TL: "USD IDR AUD", TR: "TRY EUR GEL", TM: "TMT UZS IRR", AE: "AED SAR OMR", UZ: "UZS KZT KGS", VN: "VND LAK KHR",
  YE: "YER SAR OMR",
  // Oceania
  AU: "AUD NZD PGK", NZ: "NZD AUD FJD", FJ: "FJD AUD NZD", PG: "PGK AUD SBD", SB: "SBD PGK AUD", VU: "VUV AUD XPF",
  NC: "XPF AUD VUV", PF: "XPF NZD USD", WS: "WST NZD AUD", TO: "TOP NZD FJD", KI: "AUD FJD NZD", NR: "AUD NZD FJD",
  TV: "AUD NZD FJD", GU: "USD JPY AUD", FM: "USD AUD JPY", MH: "USD AUD JPY", PW: "USD JPY AUD",
};

/** The three currencies to offer first for a country code, or the defaults when it's unknown. */
export function nearbyCurrencies(country: string | null | undefined): string[] {
  const listed = NEARBY[(country ?? "").trim().toUpperCase()];
  return listed ? listed.split(" ") : [...DEFAULT_CURRENCIES];
}

/** Every country listed, for tests. */
export const NEARBY_COUNTRIES = Object.keys(NEARBY);
