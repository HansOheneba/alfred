/** The flag of the country a currency belongs to: its code starts with the country's letters (USD is US, GHS is GH). Shared currencies such as XOF have none. */
export function flagFor(code: string): string | null {
  if (!/^[A-Z]{3}$/.test(code) || code.startsWith("X")) return null;
  return String.fromCodePoint(...[...code.slice(0, 2)].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

/** The names Alfred uses everywhere for the currencies people pick most. */
const OWN_NAMES: Record<string, string> = { GHS: "Ghana cedi", USD: "US dollar", NGN: "Nigerian naira", KES: "Kenyan shilling", GBP: "British pound", EUR: "Euro" };

export function currencyName(code: string): string {
  if (OWN_NAMES[code]) return OWN_NAMES[code];
  let name = code;
  try { name = new Intl.DisplayNames(["en"], { type: "currency" }).of(code) ?? code; } catch { /* keep the code */ }
  // "South African Rand" reads as "South African rand", like "US dollar".
  const words = name.split(" ");
  if (words.length > 1 && /^[A-Z][a-z]+$/.test(words[words.length - 1])) words[words.length - 1] = words[words.length - 1].toLowerCase();
  return words.join(" ");
}

export const capitalised = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** Every currency this browser knows, falling back to the given few. */
export function allCurrencies(fallback: readonly string[]): string[] {
  return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [...fallback];
}

/** Currencies whose code or name contains the search, up to `limit`. */
export function findCurrencies(codes: readonly string[], search: string, limit = 6): string[] {
  const term = search.trim().toLowerCase();
  if (!term) return [];
  return codes.filter((code) => code.toLowerCase().includes(term) || currencyName(code).toLowerCase().includes(term)).slice(0, limit);
}
