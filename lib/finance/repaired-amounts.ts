/**
 * Amounts typed with a letter for a digit: "1o" or "2oo" (o for 0), "l0" (l for 1). They are read as
 * the number meant, and `repaired` says so, so the payment is shown on the confirm card before it's
 * saved rather than saved on a guess. Numbers with other letters ("S10", "1pm", "1l") are left alone,
 * and so is a number joined to a word or a hyphen ("gpt-4o", or "USD1o", which the quick reader would take for cedis).
 * A message that already has a clean number ("spent 20 on room 1o1") is left as typed.
 */

/** A number that starts with a digit or l/I and has o/O among its digits, or starts with l/I before a digit. */
const TYPED = /(?<![\w.,-])(?:[lI](?=[\doO,.]*\d)|\d)[\doO]*(?:[.,][\doO]+)*(?!\w)/g;

export function repairedAmounts(text: string): { text: string; repaired: boolean } {
  const numbers = text.match(TYPED) ?? [];
  const typed = numbers.filter((token) => /[oOlI]/.test(token));
  if (!typed.length || typed.length < numbers.length) return { text, repaired: false };
  const read = text.replace(TYPED, (token) => token.replace(/[oO]/g, "0").replace(/^[lI]/, "1"));
  return { text: read, repaired: true };
}
