import { File } from 'expo-file-system';

import { apiFetch } from '@/lib/api';
import type { History, Turn, TurnBody } from '@/lib/chat-store';
import type { ChatChoice, ServerMessage } from '@/lib/thread';
import { keepPhoto } from '@/lib/thread-cache';
import { readTurnResponse, TURN_STREAM } from '@/lib/turn-stream';
import type { Send } from '@/lib/undo';

const UNREACHABLE = 'Alfred could not reach the server.';
const READ_MS = 15_000;
/** Longer than the 60 seconds the server allows a turn. */
const TURN_MS = 90_000;

/** Gives up after `ms`: a lost connection can leave a request hanging, and chat waits for each one to finish. */
async function within<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(UNREACHABLE));
    }, ms);
  });
  return Promise.race([work(controller.signal), late]).finally(() => clearTimeout(timer));
}

const read = <T,>(path: string): Promise<{ ok: boolean; body: Partial<T> & { ok?: boolean; text?: string } }> =>
  within(READ_MS, async (signal) => {
    const response = await apiFetch(path, { signal });
    return { ok: response.ok, body: await response.json().catch(() => ({})) };
  });

/** Any change outside a turn, such as Undo or a payment's category. */
export const send: Send = (path, method, body) =>
  within(READ_MS, async (signal) => {
    const response = await apiFetch(path, { method, body: JSON.stringify(body), signal });
    const { text } = (await response.json().catch(() => ({}))) as { text?: string };
    return { ok: response.ok, status: response.status, text };
  });

/** The last 80 messages, and the answer buttons for the newest one when it asks something. */
export async function loadHistory(): Promise<History> {
  try {
    const { ok, body } = await read<{ messages: ServerMessage[]; choicesNeeded: boolean }>('/api/chat?part=history');
    if (!ok || !body.ok || !body.messages) return { ok: false, text: body.text || "Your conversation couldn't load. Please try again." };
    // A payment's card has its own answers.
    const last = body.messages[body.messages.length - 1];
    if (!body.choicesNeeded || (last?.notice && last.paymentNotice?.requiresPurpose)) return { ok: true, messages: body.messages, choices: 'none' };
    const answers = await read<{ choices: ChatChoice[][]; choicesUnavailable: boolean }>('/api/chat?part=choices').catch(() => null);
    return { ok: true, messages: body.messages, choices: answers?.ok && answers.body.choices && !answers.body.choicesUnavailable ? answers.body.choices : 'failed' };
  } catch {
    return { ok: false, text: UNREACHABLE };
  }
}

type TurnReply = { ok?: boolean; text?: string; actionId?: string | null; messages?: ServerMessage[]; choices?: ChatChoice[][]; settledActionId?: string; ledgerChanged?: boolean };

async function sendPhoto({ photo, clientId }: { photo: string; clientId: string }, signal: AbortSignal): Promise<{ ok: boolean; payload: TurnReply }> {
  const image = new File(photo);
  if (!image.exists) return { ok: false, payload: { text: 'That photo isn’t on this phone any more. Choose it again.' } };
  const form = new FormData();
  form.append('clientId', clientId);
  // Expo's fetch sends its own File as a form part; React Native's { uri, name, type } isn't supported there.
  form.append('image', image);
  const response = await apiFetch('/api/chat/image', { method: 'POST', body: form, signal });
  const payload = (await response.json().catch(() => ({}))) as TurnReply;
  if (response.ok && payload.ok) keepPhoto(image, clientId);
  return { ok: response.ok, payload: { ...payload, text: payload.text || "Alfred couldn't read that image." } };
}

/** One chat turn. Each step Alfred starts goes to onStep while the reply is worked out. */
export async function sendTurn(body: TurnBody, onStep: (step: string) => void): Promise<Turn> {
  try {
    const { ok, payload } = await within(TURN_MS, async (signal) =>
      'photo' in body
        ? sendPhoto(body, signal)
        : readTurnResponse<TurnReply>(await apiFetch('/api/chat', { method: 'POST', headers: { accept: `${TURN_STREAM}, application/json` }, body: JSON.stringify(body), signal }), onStep),
    );
    if (!ok || !payload.ok) return { ok: false, text: payload.text || 'Alfred could not complete that request.' };
    const incoming = payload.messages ?? [];
    return {
      ok: true,
      // The server sends the card's id with the turn; it belongs to the newest message.
      messages: incoming.map((message, index) => (message.role === 'assistant' && index === incoming.length - 1 ? { ...message, actionId: payload.actionId ?? null } : message)),
      choices: payload.choices ?? [],
      settledActionId: payload.settledActionId,
      ledgerChanged: payload.ledgerChanged !== false,
    };
  } catch {
    return { ok: false, text: UNREACHABLE };
  }
}
