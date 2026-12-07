/** Where a text came from: a known provider, or a short slug for a bank read by the model ("ecobank"). */
export type BankSource = "momo" | "gcb" | "absa" | "hubtel" | "other" | (string & {});

const SOURCE_NAMES: Record<string, string> = { momo: "MoMo", gcb: "GCB card", absa: "Absa", hubtel: "Hubtel", other: "Bank" };

/** How a source is named to the person: "MoMo", "Absa", "Ecobank". */
/** "Paid with" for a payment whose text names no account, until another text says which one. */
export const UNKNOWN_ACCOUNT = "Account not known yet";

export function sourceName(source: BankSource): string {
  return SOURCE_NAMES[source] ?? source.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/** How Chat and Activity name a place: the bank or wallet, or for a sender Alfred has no rules for, who it was. */
export function placeName(source: string, counterparty?: string | null): string {
  const name = counterparty?.trim().replace(/\s+/g, " ") ?? "";
  if (source !== "other" || !name) return sourceName(source);
  return name === name.toUpperCase() ? name.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase()) : name;
}
