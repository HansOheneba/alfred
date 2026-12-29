export function flagFor(code: string): string | null {
  if (!/^[A-Z]{3}$/.test(code) || code.startsWith("X")) return null;
  return String.fromCodePoint(...[...code.slice(0, 2)].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

const OWN_NAMES: Record<string, string> = { GHS: "Ghana cedi", USD: "US dollar", NGN: "Nigerian naira", KES: "Kenyan shilling", GBP: "British pound", EUR: "Euro" };

export function currencyName(code: string): string {
  if (OWN_NAMES[code]) return OWN_NAMES[code];
  let name = code;
  try { name = new Intl.DisplayNames(["en"], { type: "currency" }).of(code) ?? code; } catch {}
  const words = name.split(" ");
  if (words.length > 1 && /^[A-Z][a-z]+$/.test(words[words.length - 1])) words[words.length - 1] = words[words.length - 1].toLowerCase();
  return words.join(" ");
}

export const capitalised = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export function allCurrencies(fallback: readonly string[]): string[] {
  return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [...fallback];
}

export function findCurrencies(codes: readonly string[], search: string, limit = 6): string[] {
  const term = search.trim().toLowerCase();
  if (!term) return [];
  return codes.filter((code) => code.toLowerCase().includes(term) || currencyName(code).toLowerCase().includes(term)).slice(0, limit);
}
