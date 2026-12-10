
export type ChatChoice = { label: string; choice: string; href?: undefined } | { label: string; href: string; choice?: undefined };

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  clientId: string | null;
  actionId?: string | null;
  cardExpired?: boolean;
  settled?: boolean;
  status?: 'sending' | 'failed';
};

export function newClientId(): string {
  const random = () => Math.random().toString(36).slice(2, 10);
  return `ios_${Date.now().toString(36)}_${random()}${random()}`;
}

export function mergeThread(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const next = [...current];
  for (const message of incoming) {
    const at = next.findIndex((item) => item.id === message.id || (message.clientId !== null && item.role === message.role && item.clientId === message.clientId));
    if (at === -1) next.push(message);
    else next[at] = message;
  }
  return next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function cardAnswers(text: string): { confirm: string; cancel: string } {
  const said = text.trim();
  if (/^\d{1,2} \w{3} hasn't come yet\. Is this from last year\?$/.test(said)) return { confirm: 'Yes, last year', cancel: "No, it's coming up" };
  if (/^Before I log .+ card is still open\. Save it or drop it\?$/.test(said)) return { confirm: 'Save it', cancel: 'Drop it' };
  return { confirm: 'Confirm', cancel: 'Cancel' };
}
