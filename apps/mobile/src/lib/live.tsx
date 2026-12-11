import { uuid } from 'expo';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { apiFetch } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { createUnread, type Unread } from '@/lib/unread';

/** A new row in the conversation, or the connection coming back after rows may have been missed. */
export type LiveEvent = { type: 'inserted'; id: string } | { type: 'rejoined' };

type Live = {
  /** Replies not read yet, for the tab's badge. */
  count: number;
  /** False only in the background: Control Centre or a notification over the app doesn't count. */
  onScreen: boolean;
  unread: Unread;
  listen: (listener: (event: LiveEvent) => void) => () => void;
};

const LiveContext = createContext<Live | null>(null);

function useOnScreen(): boolean {
  const [onScreen, setOnScreen] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const changes = AppState.addEventListener('change', (state) => setOnScreen(state !== 'background'));
    return () => changes.remove();
  }, []);
  return onScreen;
}

/** Alfred's one live connection while someone is signed in and the app is on screen. It only says something is new; reading it goes through the API. */
export function LiveProvider({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  const onScreen = useOnScreen();
  const [count, setCount] = useState(0);
  const [listeners] = useState(() => new Set<(event: LiveEvent) => void>());
  const [unread] = useState(() =>
    createUnread({
      ownerId,
      presenceId: uuid.v4(),
      request: async (method, body) => {
        const response = await apiFetch('/api/chat/notifications', { method, headers: { 'x-alfred-owner': ownerId }, ...(body ? { body: JSON.stringify(body) } : {}) });
        return response.ok ? response.json() : null;
      },
      show: setCount,
    }),
  );

  useEffect(() => {
    if (!onScreen) return;
    const tell = (event: LiveEvent) => listeners.forEach((listener) => listener(event));
    let first = true;
    void unread.load();
    const channel = supabase
      // A name of its own each time: closing the last one takes a moment, and two can't share a name.
      .channel(`alfred-app-${uuid.v4()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `owner_id=eq.${ownerId}` }, (change) => {
        const row = change.new as { id?: string; owner_id?: string; role?: string };
        if (row.owner_id !== ownerId || !row.id || (row.role !== 'user' && row.role !== 'assistant')) return;
        tell({ type: 'inserted', id: row.id });
        if (row.role === 'assistant' && !unread.present()) void unread.load();
      })
      .subscribe((status) => {
        // Any word from the connection before this one means it struggled or dropped, so rows may have been missed.
        const missed = !first;
        first = false;
        if (status !== 'SUBSCRIBED' || !missed) return;
        tell({ type: 'rejoined' });
        if (!unread.present()) void unread.load();
      });
    return () => void supabase.removeChannel(channel);
  }, [onScreen, ownerId, unread, listeners]);

  const live = useMemo<Live>(
    () => ({
      count,
      onScreen,
      unread,
      listen: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    }),
    [count, onScreen, unread, listeners],
  );
  return <LiveContext.Provider value={live}>{children}</LiveContext.Provider>;
}

export function useLive(): Live {
  const live = useContext(LiveContext);
  if (!live) throw new Error('useLive needs a LiveProvider above it.');
  return live;
}
