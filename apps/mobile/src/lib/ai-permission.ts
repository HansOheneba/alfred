import * as SecureStore from 'expo-secure-store';
import { useEffect, useSyncExternalStore } from 'react';

import { agreed, AI_PERMISSION } from '@/lib/ai-view';
import { clearKey } from '@/lib/automation';

export type AiPermission = 'checking' | 'given' | 'needed';

const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
const keyFor = (ownerId: string) => `ai-permission.${ownerId}`;

let current: { ownerId: string; permission: AiPermission } | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function show(ownerId: string, permission: AiPermission) {
  current = { ownerId, permission };
  listeners.forEach((listener) => listener());
}

/** Whether this person has agreed, on this phone, to share their data with Claude. */
export function useAiPermission(ownerId: string | null): AiPermission {
  const shown = useSyncExternalStore(subscribe, () => current);
  useEffect(() => {
    if (!ownerId) current = null;
    if (!ownerId || current?.ownerId === ownerId) return;
    show(ownerId, 'checking');
    void SecureStore.getItemAsync(keyFor(ownerId), options)
      .catch(() => null)
      .then((kept) => {
        if (current?.ownerId === ownerId && current.permission === 'checking') show(ownerId, agreed(kept) ? 'given' : 'needed');
      });
  }, [ownerId]);
  if (!ownerId) return 'given';
  return shown?.ownerId === ownerId ? shown.permission : 'checking';
}

export function giveAiPermission(ownerId: string): void {
  void SecureStore.setItemAsync(keyFor(ownerId), AI_PERMISSION, options).catch(() => undefined);
  show(ownerId, 'given');
}

/** Also stops this phone sending payment texts, since Claude reads some of them. */
export async function stopAiPermission(ownerId: string): Promise<void> {
  await Promise.allSettled([SecureStore.deleteItemAsync(keyFor(ownerId), options), clearKey()]);
  show(ownerId, 'needed');
}
