/**
 * Amounts typed with a letter for a digit: "1o" or "2oo" (o for 0), "l0" (l for 1). They are read as
 * the number meant, and `repaired` says so, so the payment is shown on the confirm card before it's
 * saved rather than saved on a guess. Numbers with other letters ("S10", "1pm", "1l") are left alone,
 * and so is a number joined to a word or a hyphen ("gpt-4o"), unless the word is a currency ("GHS2oo").
 * A message that already has a clean number ("spent 20 on room 1o1") is left as typed.
 */

const CURRENCY = ["ghs", "ghc", "usd", "eur", "gbp", "ngn", "kes", "ksh"]
  .map((code) => code.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`)).join("|");

/** A number that starts with a digit or l/I and has o/O among its digits, or starts with l/I before a digit. */
const TYPED = new RegExp(String.raw`(?:(?<![\w.,-])|(?<=(?<!\w)(?:${CURRENCY})))(?:[lI](?=[\doO,.]*\d)|\d)[\doO]*(?:[.,][\doO]+)*(?!\w)`, "g");

export function repairedAmounts(text: string): { text: string; repaired: boolean } {
  const numbers = text.match(TYPED) ?? [];
  const typed = numbers.filter((token) => /[oOlI]/.test(token));
  if (!typed.length || typed.length < numbers.length) return { text, repaired: false };
  const read = text.replace(TYPED, (token) => token.replace(/[oO]/g, "0").replace(/^[lI]/, "1"));
  return { text: read, repaired: true };
}
