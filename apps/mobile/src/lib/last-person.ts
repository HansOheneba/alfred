import * as SecureStore from 'expo-secure-store';

import { clearKey } from '@/lib/automation';
import { forgetPush } from '@/lib/push';

const KEY = 'alfred.last-person';
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

/** A session can be lost without a sign-out. Then the next person must not inherit the last one's logging key or notifications. */
export async function leaveLastPerson(ownerId: string): Promise<void> {
  const last = await SecureStore.getItemAsync(KEY, options);
  if (last === ownerId) return;
  if (last) await Promise.all([clearKey(), forgetPush()]);
  await SecureStore.setItemAsync(KEY, ownerId, options);
}
