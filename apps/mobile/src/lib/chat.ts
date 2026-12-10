import { apiFetch } from '@/lib/api';
import { type ChatChoice, type ChatMessage } from '@/lib/thread';
import { readTurnResponse, TURN_STREAM } from '@/lib/turn-stream';

export { cardAnswers, mergeThread, newClientId, type ChatChoice, type ChatMessage } from '@/lib/thread';

type ServerMessage = Omit<ChatMessage, 'settled' | 'status'>;

function fromServer(message: ServerMessage): ChatMessage {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    createdAt: message.createdAt,
    clientId: message.clientId,
    actionId: message.actionId ?? null,
    cardExpired: message.cardExpired,
  };
}

function failure(status: number, text: string | undefined, fallback: string): Error {
  const error = new Error(text || fallback);
  (error as Error & { status?: number }).status = status;
  return error;
}

/** The last 80 messages, and the answer buttons for the newest one when it asks something. */
export async function loadHistory(): Promise<{ messages: ChatMessage[]; choices: ChatChoice[][] }> {
  const response = await apiFetch('/api/chat?part=history');
  const body = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string; messages?: ServerMessage[]; choicesNeeded?: boolean };
  if (!response.ok || !body.ok) throw failure(response.status, body.text, 'Alfred could not load your conversation.');
  const messages = (body.messages ?? []).map(fromServer);
  if (!body.choicesNeeded) return { messages, choices: [] };
  const extra = await apiFetch('/api/chat?part=choices').then((r) => r.json() as Promise<{ choices?: ChatChoice[][] }>).catch(() => ({ choices: [] }));
  return { messages, choices: extra.choices ?? [] };
}

export type TurnBody =
  | { text: string; clientId: string }
  | { decision: 'confirm' | 'cancel'; actionId: string; clientId: string }
  | { choice: string; clientId: string };

export type TurnResult = {
  ok?: boolean;
  text?: string;
  actionId?: string | null;
  messages?: ServerMessage[];
  choices?: ChatChoice[][];
  settledActionId?: string;
  /** Whether the turn changed the books, so the money tabs read them again. */
  ledgerChanged?: boolean;
};

/** One chat turn. Each step Alfred starts goes to onStep while the reply is worked out. */
export async function sendTurn(
  body: TurnBody,
  onStep: (step: string) => void,
): Promise<{ messages: ChatMessage[]; choices: ChatChoice[][]; settledActionId?: string; ledgerChanged: boolean }> {
  const response = await apiFetch('/api/chat', {
    method: 'POST',
    headers: { accept: `${TURN_STREAM}, application/json` },
    body: JSON.stringify(body),
  });
  const { ok, payload } = await readTurnResponse<TurnResult>(response, onStep);
  if (!ok || !payload.ok) throw failure(response.status, payload.text, 'Alfred could not complete that request.');
  const incoming = payload.messages ?? [];
  const messages = incoming.map((message, index) => {
    const view = fromServer(message);
    // The card's id comes with the turn, for the newest message Alfred sent.
    return message.role === 'assistant' && index === incoming.length - 1 ? { ...view, actionId: payload.actionId ?? null } : view;
  });
  // The server says false only when it's sure nothing changed, so a reply without it counts as a change.
  return { messages, choices: payload.choices ?? [], settledActionId: payload.settledActionId, ledgerChanged: payload.ledgerChanged !== false };
}
