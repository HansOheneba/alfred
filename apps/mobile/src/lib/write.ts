import * as Haptics from 'expo-haptics';
import { useCallback, useState } from 'react';

import { apiFetch } from '@/lib/api';

export type WriteResult<T> = { ok: true; body: T } | { ok: false; text: string };

/**
 * Sends a change to one of Alfred's routes. A refusal (4xx) shows the server's own
 * words, which say what to fix; a server fault shows `fallback`.
 */
export async function write<T extends object = object>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body: unknown, fallback: string): Promise<WriteResult<T>> {
  try {
    const response = await apiFetch(path, { method, body: JSON.stringify(body) });
    const reply = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string } & Partial<T>;
    if (response.ok && reply.ok) return { ok: true, body: reply as T };
    return { ok: false, text: response.status < 500 && reply.text ? reply.text : fallback };
  } catch {
    return { ok: false, text: 'Alfred could not reach the server.' };
  }
}

export type Edit = { status: 'editing' } | { status: 'saving' } | { status: 'failed'; text: string };

export const succeeded = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
export const failed = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);

/** One form's save: saving while the request runs, failed with the reason, and a haptic either way. */
export function useEdit() {
  const [edit, setEdit] = useState<Edit>({ status: 'editing' });
  const run = useCallback(async <T,>(request: () => Promise<WriteResult<T>>): Promise<T | null> => {
    setEdit({ status: 'saving' });
    const result = await request();
    if (result.ok) {
      succeeded();
      setEdit({ status: 'editing' });
      return result.body;
    }
    failed();
    setEdit({ status: 'failed', text: result.text });
    return null;
  }, []);
  const reset = useCallback(() => setEdit({ status: 'editing' }), []);
  return { edit, run, reset };
}
