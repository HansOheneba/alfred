import type { ChatMessage } from './thread';

/** How the last messages are kept on the phone, so the conversation opens at once. Only for the person and server they came from. */
const KEEP = 40;

export function packCopy(ownerId: string, api: string, messages: ChatMessage[]): string {
  const known = messages.filter((message) => message.status !== 'sending' && message.status !== 'failed');
  return JSON.stringify({ ownerId, api, messages: known.slice(-KEEP).map((message) => ({ ...message, photo: undefined })) });
}

/** Anyone else's copy, another server's, or a damaged one reads as nothing kept. */
export function unpackCopy(kept: string, ownerId: string, api: string): ChatMessage[] {
  try {
    const copy = JSON.parse(kept) as { ownerId?: string; api?: string; messages?: ChatMessage[] };
    return copy.ownerId === ownerId && copy.api === api && Array.isArray(copy.messages) ? copy.messages : [];
  } catch {
    return [];
  }
}
