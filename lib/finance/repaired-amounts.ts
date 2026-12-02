/**
 * Amounts typed with a letter for a digit: "1o" or "2oo" (o for 0), "l0" (l for 1). They are read as
 * the number meant, and `repaired` says so, so the payment is shown on the confirm card before it's
 * saved rather than saved on a guess. Numbers with other letters ("S10", "1pm", "1l") are left alone.
 */

/** A number that starts with a digit or l/I and has o/O among its digits, or starts with l/I before a digit. */
const TYPED = /(?<![\w.,])(?:[lI](?=[\doO,.]*\d)|\d)[\doO]*(?:[.,][\doO]+)*(?![\w])/g;

export function repairedAmounts(text: string): { text: string; repaired: boolean } {
  let repaired = false;
  const read = text.replace(TYPED, (token) => {
    if (!/[oOlI]/.test(token) || !/\d/.test(token)) return token;
    repaired = true;
    return token.replace(/[oO]/g, "0").replace(/^[lI]/, "1");
  });
  return { text: read, repaired };
}
