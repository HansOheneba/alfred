const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function dropRepeatedName(text: string, name: string | null | undefined, recentReplies: readonly string[]): string {
  const said = name?.trim();
  if (!said) return text;
  const named = new RegExp(`\\b${escape(said)}\\b`, "i");
  if (!named.test(text) || !recentReplies.some((reply) => named.test(reply))) return text;
  return text
    .replace(new RegExp(`,\\s*${escape(said)}\\b(?=\\s*[.!?,:;—–-]|\\s*$)`, "gi"), "")
    .replace(new RegExp(`(^|[.!?]\\s+|\\n)${escape(said)},\\s*(\\p{L})`, "giu"), (_, start: string, letter: string) => start + letter.toUpperCase());
}

const STOCK_OPENER = /^(?:got it|gotcha|noted|alright|all right|okay|ok|sure thing)\b\s*[,.!:—–-]+\s+(?=\S)/i;

export function dropStockOpener(text: string): string {
  if (!STOCK_OPENER.test(text)) return text;
  const rest = text.replace(STOCK_OPENER, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
