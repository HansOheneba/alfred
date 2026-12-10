export type BankSource = "momo" | "gcb" | "absa" | "hubtel" | "other" | (string & {});

const SOURCE_NAMES: Record<string, string> = { momo: "MoMo", gcb: "GCB card", absa: "Absa", hubtel: "Hubtel", other: "Bank" };

export const UNKNOWN_ACCOUNT = "Account not known yet";

export function sourceName(source: BankSource): string {
  return SOURCE_NAMES[source] ?? source.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export function placeName(source: string, counterparty?: string | null): string {
  const name = counterparty?.trim().replace(/\s+/g, " ") ?? "";
  if (source !== "other" || !name) return sourceName(source);
  return name === name.toUpperCase() ? name.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase()) : name;
}
