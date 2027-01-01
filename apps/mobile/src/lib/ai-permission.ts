import * as SecureStore from 'expo-secure-store';
import { useEffect, useSyncExternalStore } from 'react';
import { Keyboard } from 'react-native';

import { createAiPermission, type AiPermission } from '@/lib/ai-store';
import { AI_PERMISSION } from '@/lib/ai-view';
import { allowAi } from '@/lib/automation';
import { leaveLastPerson } from '@/lib/last-person';

const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
const keyFor = (ownerId: string) => `ai-permission.${ownerId}`;

const store = createAiPermission({
  read: (ownerId) => SecureStore.getItemAsync(keyFor(ownerId), options),
  save: (ownerId) => SecureStore.setItemAsync(keyFor(ownerId), AI_PERMISSION, options),
  forget: (ownerId) => SecureStore.deleteItemAsync(keyFor(ownerId), options),
  allowTexts: async (ownerId, allowed) => {
    // The key may still be the last person's, and this yes isn't theirs.
    await leaveLastPerson(ownerId);
    await allowAi(allowed);
  },
  hideKeyboard: () => Keyboard.dismiss(),
});

/** Whether this person has agreed, on this phone, to share their data with the AI. Used once, in the layout: it also follows who is signed in. */
export function useAiPermission(ownerId: string | null): AiPermission {
  const state = useAiState();
  useEffect(() => void store.follow(ownerId), [ownerId]);
  if (!ownerId) return 'needed';
  return state.ownerId === ownerId ? state.permission : 'checking';
}

export const useAiState = () => useSyncExternalStore(store.subscribe, store.getState);
export const aiAllowed = () => store.getState().permission === 'given';

/** Call before anything goes to the AI. Only from a screen with nothing open over it: iOS can't show two sheets from one place. */
export const askForAi = store.ask;
export const giveAiPermission = store.give;
export const notNowAi = store.notNow;
export const stopAiPermission = store.stop;
