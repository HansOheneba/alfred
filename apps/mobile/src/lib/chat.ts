import { File } from 'expo-file-system';

import { apiFetch } from '@/lib/api';
import type { History, Turn, TurnBody } from '@/lib/chat-store';
import type { ChatChoice, ServerMessage } from '@/lib/thread';
import { deleteQuietly } from '@/lib/thread-cache';
import { readTurnResponse, TURN_STREAM } from '@/lib/turn-stream';

const UNREACHABLE = 'Alfred could not reach the server.';
const READ_MS = 15_000;

/** A read gives up after a while: one left hanging by a lost connection would hold up every read after it. */
async function read<T>(path: string): Promise<{ ok: boolean; body: Partial<T> & { ok?: boolean; text?: string } }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(UNREACHABLE));
    }, READ_MS);
  });
  const answer = apiFetch(path, { signal: controller.signal }).then(async (response) => ({ ok: response.ok, body: await response.json().catch(() => ({})) }));
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/** The last 80 messages, and the answer buttons for the newest one when it asks something. */
export async function loadHistory(): Promise<History> {
  try {
    const { ok, body } = await read<{ messages: ServerMessage[]; choicesNeeded: boolean }>('/api/chat?part=history');
    if (!ok || !body.ok || !body.messages) return { ok: false, text: body.text || "Your conversation couldn't load. Please try again." };
    if (!body.choicesNeeded) return { ok: true, messages: body.messages, choices: 'none' };
    const answers = await read<{ choices: ChatChoice[][]; choicesUnavailable: boolean }>('/api/chat?part=choices').catch(() => null);
    return { ok: true, messages: body.messages, choices: answers?.ok && answers.body.choices && !answers.body.choicesUnavailable ? answers.body.choices : 'failed' };
  } catch {
    return { ok: false, text: UNREACHABLE };
  }
}

type TurnReply = { ok?: boolean; text?: string; actionId?: string | null; messages?: ServerMessage[]; choices?: ChatChoice[][]; settledActionId?: string; ledgerChanged?: boolean };

async function sendPhoto({ photo, clientId }: { photo: string; clientId: string }): Promise<{ ok: boolean; payload: TurnReply }> {
  const image = new File(photo);
  if (!image.exists) return { ok: false, payload: { text: 'That photo isn’t on this phone any more. Choose it again.' } };
  const form = new FormData();
  form.append('clientId', clientId);
  // Expo's fetch sends its own File as a form part; React Native's { uri, name, type } isn't supported there.
  form.append('image', image);
  const response = await apiFetch('/api/chat/image', { method: 'POST', body: form });
  const payload = (await response.json().catch(() => ({}))) as TurnReply;
  if (response.ok && payload.ok) deleteQuietly(image);
  return { ok: response.ok, payload: { ...payload, text: payload.text || "Alfred couldn't read that image." } };
}

/** One chat turn. Each step Alfred starts goes to onStep while the reply is worked out. */
export async function sendTurn(body: TurnBody, onStep: (step: string) => void): Promise<Turn> {
  try {
    const { ok, payload } =
      'photo' in body
        ? await sendPhoto(body)
        : await readTurnResponse<TurnReply>(await apiFetch('/api/chat', { method: 'POST', headers: { accept: `${TURN_STREAM}, application/json` }, body: JSON.stringify(body) }), onStep);
    if (!ok || !payload.ok) return { ok: false, text: payload.text || 'Alfred could not complete that request.' };
    const incoming = payload.messages ?? [];
    return {
      ok: true,
      // The card's id comes with the turn, for the newest message Alfred sent.
      messages: incoming.map((message, index) => (message.role === 'assistant' && index === incoming.length - 1 ? { ...message, actionId: payload.actionId ?? null } : message)),
      choices: payload.choices ?? [],
      settledActionId: payload.settledActionId,
      ledgerChanged: payload.ledgerChanged !== false,
    };
  } catch {
    return { ok: false, text: UNREACHABLE };
  }
}
