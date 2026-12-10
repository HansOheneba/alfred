
const TYPED = /(?<![\w.,-])(?:[lI](?=[\doO,.]*\d)|\d)[\doO]*(?:[.,][\doO]+)*(?!\w)/g;

export function repairedAmounts(text: string): { text: string; repaired: boolean } {
  const numbers = text.match(TYPED) ?? [];
  const typed = numbers.filter((token) => /[oOlI]/.test(token));
  if (!typed.length || typed.length < numbers.length) return { text, repaired: false };
  const read = text.replace(TYPED, (token) => token.replace(/[oO]/g, "0").replace(/^[lI]/, "1"));
  return { text: read, repaired: true };
}
