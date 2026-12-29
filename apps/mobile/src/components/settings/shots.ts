import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { apiFetch } from '@/lib/api';
import type { FeedbackKind } from '@/lib/account-view';
import type { WriteResult } from '@/lib/write';

const MAX_SIDE = 1600;
/** The server refuses a screenshot over 1.4 MB. */
const QUALITY = [0.8, 0.5, 0.25];
const MAX_BYTES = 1_400_000;

async function shrink(uri: string): Promise<string> {
  const image = await ImageManipulator.manipulate(uri, { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE }).renderAsync();
  for (const compress of QUALITY) {
    const saved = (await image.saveAsync({ format: SaveFormat.JPEG, compress })).uri;
    if (new File(saved).size <= MAX_BYTES) return saved;
  }
  throw new Error('Too big');
}

/** The iOS photo picker hands over only what's picked, so it needs no permission. */
export async function pickShots(room: number): Promise<{ uris: string[]; unreadable: boolean }> {
  try {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: room });
    if (picked.canceled) return { uris: [], unreadable: false };
    const made = await Promise.all(picked.assets.slice(0, room).map((asset) => shrink(asset.uri).catch(() => null)));
    const uris = made.filter((uri) => uri !== null);
    return { uris, unreadable: uris.length < made.length };
  } catch {
    return { uris: [], unreadable: true };
  }
}

export async function sendFeedback(kind: FeedbackKind | null, body: string, shots: readonly string[]): Promise<WriteResult<object>> {
  const form = new FormData();
  if (kind) form.append('kind', kind);
  form.append('body', body.trim());
  // Expo's fetch sends its own File as a form part, as in lib/chat.ts.
  for (const uri of shots) form.append('screenshot', new File(uri));
  try {
    const response = await apiFetch('/api/feedback', { method: 'POST', body: form });
    const reply = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string };
    return response.ok && reply.ok ? { ok: true, body: {} } : { ok: false, text: reply.text || 'That didn’t go through. Try again.' };
  } catch {
    return { ok: false, text: 'Alfred could not reach the server.' };
  }
}
