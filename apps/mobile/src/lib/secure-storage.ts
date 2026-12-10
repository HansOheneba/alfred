import * as SecureStore from 'expo-secure-store';

/** The Keychain warns above about 2 KB a value, and a Supabase session can be bigger, so long values are split. */
const CHUNK = 1800;

const safeKey = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_');
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

async function count(key: string): Promise<number> {
  const stored = await SecureStore.getItemAsync(`${key}.n`, options);
  return stored ? Number(stored) || 0 : 0;
}

async function removeChunks(key: string): Promise<void> {
  const n = await count(key);
  await Promise.all(Array.from({ length: n }, (_, i) => SecureStore.deleteItemAsync(`${key}.${i}`, options)));
  await SecureStore.deleteItemAsync(`${key}.n`, options);
}

/** Keeps the signed-in session in the iOS Keychain, the storage Supabase's client asks for. */
export const secureStorage = {
  async getItem(name: string): Promise<string | null> {
    const key = safeKey(name);
    const n = await count(key);
    if (n === 0) return null;
    const parts = await Promise.all(Array.from({ length: n }, (_, i) => SecureStore.getItemAsync(`${key}.${i}`, options)));
    return parts.some((part) => part === null) ? null : parts.join('');
  },
  async setItem(name: string, value: string): Promise<void> {
    const key = safeKey(name);
    await removeChunks(key);
    const parts = value.match(new RegExp(`[\\s\\S]{1,${CHUNK}}`, 'g')) ?? [''];
    await Promise.all(parts.map((part, i) => SecureStore.setItemAsync(`${key}.${i}`, part, options)));
    await SecureStore.setItemAsync(`${key}.n`, String(parts.length), options);
  },
  async removeItem(name: string): Promise<void> {
    await removeChunks(safeKey(name));
  },
};
