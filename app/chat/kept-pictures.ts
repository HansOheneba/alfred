/** Pictures sent in Chat, kept only in this browser so they still show in their bubbles. Alfred's servers don't store them. */
const STORE = "pictures";

type Kept = { ownerId: string; clientId: string; picture: Blob };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("alfred-chat-pictures", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: ["ownerId", "clientId"] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Null when the browser won't store anything, as in some private windows: the bubble shows words instead. */
async function use<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const database = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE, mode);
        const request = run(transaction.objectStore(STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  } catch {
    return null;
  }
}

export async function keepPicture(ownerId: string, clientId: string, picture: Blob): Promise<void> {
  await use("readwrite", (store) => store.put({ ownerId, clientId, picture } satisfies Kept));
}

export async function keptPicture(ownerId: string, clientId: string): Promise<Blob | null> {
  const kept = await use<Kept | undefined>("readonly", (store) => store.get([ownerId, clientId]));
  return kept?.picture ?? null;
}

export async function forgetPictures(): Promise<void> {
  await use("readwrite", (store) => store.clear());
}
