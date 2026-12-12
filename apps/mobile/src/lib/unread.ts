/** No React, so the root vitest suite can test it. */

type Snapshot = { initialized: boolean; unreadCount: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readSnapshot(body: unknown, ownerId: string): Snapshot | null {
  const data = body as Partial<Snapshot & { ok: boolean; ownerId: string }> | null;
  if (data?.ok !== true || data.ownerId !== ownerId || typeof data.initialized !== 'boolean') return null;
  return Number.isSafeInteger(data.unreadCount) && data.unreadCount! >= 0 ? { initialized: data.initialized, unreadCount: data.unreadCount! } : null;
}

export const badgeText = (count: number) => (count > 99 ? '99+' : String(count));

export function createUnread({ ownerId, presenceId, request, show }: {
  ownerId: string;
  /** One per visit, so closing the app doesn't mark the web closed too. */
  presenceId: string;
  /** Gives the unchecked body from /api/chat/notifications. */
  request: (method: 'GET' | 'POST', body?: object) => Promise<unknown>;
  show: (count: number) => void;
}) {
  let asked = 0;
  let shown = 0;
  let present = false;
  let readId: string | null = null;

  /** A failed answer, or one older than what's shown, leaves the count alone. */
  async function ask(method: 'GET' | 'POST', body?: object): Promise<Snapshot | null> {
    const mine = ++asked;
    const snapshot = readSnapshot(await request(method, body).catch(() => null), ownerId);
    if (snapshot && mine > shown) {
      shown = mine;
      show(snapshot.unreadCount);
    }
    return snapshot;
  }

  return {
    async load() {
      const snapshot = await ask('GET');
      if (snapshot && !snapshot.initialized) await ask('POST', { op: 'initialize' });
    },
    async seen(messageId: string) {
      if (!UUID.test(messageId) || (present && readId === messageId)) return;
      present = true;
      readId = messageId;
      const snapshot = await ask('POST', { op: 'read', messageId, presenceId, active: true });
      // Didn't get through, so the next call tries again.
      if (!snapshot && readId === messageId) readId = null;
    },
    left() {
      if (!present) return;
      present = false;
      void ask('POST', { op: 'read', messageId: null, presenceId, active: false });
    },
    present: () => present,
  };
}

export type Unread = ReturnType<typeof createUnread>;
