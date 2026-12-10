import { LIMITS } from "@/lib/config";

const BASE_MINOR = 100_000_000_00;

const UNITS_PER_DOLLAR: Record<number, string> = {
  1: "USD EUR GBP CHF CAD AUD NZD SGD PLN AED SAR QAR BRL MYR ILS KWD BHD OMR JOD BGN RON PEN GEL BND FJD BBD BSD BMD KYD XCD AZN TND LYD",
  10: "GHS ZAR CNY HKD MXN SEK NOK DKK TRY EGP MAD THB CZK ZMW BWP NAD SZL LSL TWD UAH MOP MDL GTQ BOB TTD HRK MVR SCR MUR GMD ETB HNL NIO SRD",
  100: "INR KES JPY PHP RUB PKR BDT LKR NPR DZD ISK ALL RSD MKD KGS AFN DOP JMD CVE HTG VUV MZN LRD YER KZT AMD CRC GYD ZWL XPF DJF KMF SDG AOA",
  1000: "NGN XOF XAF KRW TZS RWF MWK CLP HUF ARS COP IQD MMK KHR MNT BIF CDF SOS MGA PYG UGX SYP",
};

const SCALE = new Map<string, number>(Object.entries(UNITS_PER_DOLLAR).flatMap(([scale, codes]) => codes.split(" ").map((code) => [code, Number(scale)] as const)));

export function capMinor(currency: string | null | undefined): number {
  const scale = currency ? SCALE.get(currency.toUpperCase()) : undefined;
  return scale ? Math.min(BASE_MINOR * scale, LIMITS.maxMinor) : LIMITS.maxMinor;
}

export function overCap(amount: string | number, currency: string | null | undefined): boolean {
  const value = typeof amount === "number" ? amount : Number(String(amount).replace(/[,\s]/g, ""));
  return Number.isFinite(value) && Math.round(value * 100) > capMinor(currency);
}

export function capText(currency: string | null | undefined): string {
  return (capMinor(currency) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
