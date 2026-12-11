/** Alfred's words as blocks: lines starting "• " become a list, the rest are paragraphs. */
export type TextBlock = { list: boolean; lines: string[] };

export function textBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  for (const line of text.split('\n')) {
    const list = line.startsWith('• ');
    const last = blocks[blocks.length - 1];
    const said = list ? line.slice(2) : line;
    if (last && last.list === list) last.lines.push(said);
    else blocks.push({ list, lines: [said] });
  }
  return blocks.flatMap((block) => {
    if (block.list) return [block];
    const said = block.lines.join('\n').trim();
    return said ? [{ list: false, lines: [said] }] : [];
  });
}

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** How many words of a reply to show after `elapsed` ms: quick, and never longer than about a second and a half. */
export function revealedWords(total: number, elapsed: number): number {
  if (total <= 0) return 0;
  const perWord = Math.min(28, Math.max(9, 1400 / total));
  return Math.min(total, Math.floor(elapsed / perWord) + 1);
}

/** The first `count` words, with the spaces and line breaks between them. */
export function firstWords(text: string, count: number): string {
  let seen = 0;
  return text
    .split(/(\s+)/)
    .filter((part) => (part.trim() ? ++seen <= count : seen < count))
    .join('');
}
