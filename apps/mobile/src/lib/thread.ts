/** The chat thread's pure parts: no imports, so the root vitest suite can check them against the server's rules. */

/** An answer button under Alfred's message: a choice to send back, or a page of the web app to open. */
export type ChatChoice = { label: string; choice: string; href?: undefined } | { label: string; href: string; choice?: undefined };

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  clientId: string | null;
  /** Alfred is waiting for Confirm or Cancel on this message. */
  actionId?: string | null;
  cardExpired?: boolean;
  settled?: boolean;
  /** Only on the person's own message while it's on its way, or when it didn't get through. */
  status?: 'sending' | 'failed';
};

/** Same shape the server checks: 8 to 80 letters, digits, - or _. */
export function newClientId(): string {
  const random = () => Math.random().toString(36).slice(2, 10);
  return `ios_${Date.now().toString(36)}_${random()}${random()}`;
}

/** Merges new messages into the thread by id, so a reply never shows twice. Matches the person's own pending message by clientId. */
export function mergeThread(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const next = [...current];
  for (const message of incoming) {
    const at = next.findIndex((item) => item.id === message.id || (message.clientId !== null && item.role === message.role && item.clientId === message.clientId));
    if (at === -1) next.push(message);
    else next[at] = message;
  }
  return next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** A card's two answers, as on the web (lib/finance/said-day.ts cardAnswers). */
export function cardAnswers(text: string): { confirm: string; cancel: string } {
  const said = text.trim();
  if (/^\d{1,2} \w{3} hasn't come yet\. Is this from last year\?$/.test(said)) return { confirm: 'Yes, last year', cancel: "No, it's coming up" };
  if (/^Before I log .+ card is still open\. Save it or drop it\?$/.test(said)) return { confirm: 'Save it', cancel: 'Drop it' };
  return { confirm: 'Confirm', cancel: 'Cancel' };
}
