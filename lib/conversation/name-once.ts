/**
 * The model is told to use the person's name now and then, but it still opens reply after reply with
 * "Got it, Ama." When one of Alfred's last few replies already named them, the name comes out of this one.
 */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function dropRepeatedName(text: string, name: string | null | undefined, recentReplies: readonly string[]): string {
  const said = name?.trim();
  if (!said) return text;
  const named = new RegExp(`\\b${escape(said)}\\b`, "i");
  if (!named.test(text) || !recentReplies.some((reply) => named.test(reply))) return text;
  return text
    // "Got it, Ama." → "Got it."
    .replace(new RegExp(`,\\s*${escape(said)}\\b(?=\\s*[.!?,:;—–-]|\\s*$)`, "gi"), "")
    // "Ama, that's saved." → "That's saved."
    .replace(new RegExp(`(^|[.!?]\\s+|\\n)${escape(said)},\\s*(\\p{L})`, "giu"), (_, start: string, letter: string) => start + letter.toUpperCase());
}

/** A stock opener before the real reply: "Got it, GH₵50.00 is saved." */
const STOCK_OPENER = /^(?:got it|gotcha|noted|alright|all right|okay|ok|sure thing)\b\s*[,.!:—–-]+\s+(?=\S)/i;

/** The reply without a stock "Got it" opener, so it starts with what happened. A reply that is only "Got it." stays. */
export function dropStockOpener(text: string): string {
  if (!STOCK_OPENER.test(text)) return text;
  const rest = text.replace(STOCK_OPENER, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
