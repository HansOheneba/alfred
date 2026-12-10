import { useFocusEffect } from 'expo-router';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

import { apiFetch } from '@/lib/api';
import type { Overview } from '@/lib/overview-view';

export type OverviewLoad =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; overview: Overview; refreshing: boolean }
  | { status: 'updating'; text: string }
  | { status: 'error'; text: string };

type Settled = { status: 'ready'; overview: Overview } | { status: 'updating'; text: string } | { status: 'error'; text: string };

const UPDATING = 'Alfred is updating your financial view. Please try again shortly.';

async function readOverview(): Promise<Settled> {
  try {
    const response = await apiFetch('/api/overview');
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; updating?: boolean; text?: string; overview?: Overview };
    if (body.updating) return { status: 'updating', text: body.text || UPDATING };
    if (!response.ok || !body.ok || !body.overview) return { status: 'error', text: body.text || 'Alfred could not load your finances.' };
    return { status: 'ready', overview: body.overview };
  } catch {
    return { status: 'error', text: 'Alfred could not reach the server.' };
  }
}

type OverviewStore = {
  load: OverviewLoad;
  ensure: () => void;
  refresh: () => Promise<void>;
  markStale: () => void;
  changed: () => Promise<void>;
};

const OverviewContext = createContext<OverviewStore | null>(null);

export function OverviewProvider({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<OverviewLoad>({ status: 'idle' });
  const stale = useRef(true);
  const running = useRef<Promise<void> | null>(null);

  const read = useCallback((pulled: boolean) => {
    if (pulled) setLoad((current) => (current.status === 'ready' ? { ...current, refreshing: true } : current));
    if (running.current) return running.current;
    stale.current = false;
    setLoad((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    const run = readOverview()
      .then((next) => {
        if (next.status !== 'ready') stale.current = true;
        setLoad(next.status === 'ready' ? { ...next, refreshing: false } : next);
      })
      .finally(() => {
        running.current = null;
      });
    running.current = run;
    return run;
  }, []);

  const ensure = useCallback(() => {
    if (stale.current) void read(false);
  }, [read]);
  const refresh = useCallback(() => read(true), [read]);
  const markStale = useCallback(() => {
    stale.current = true;
  }, []);
  // A read already running may have started before the change, so the fresh read waits for it.
  const changed = useCallback(async () => {
    await running.current;
    await read(false);
  }, [read]);
  const store = useMemo<OverviewStore>(() => ({ load, ensure, refresh, markStale, changed }), [load, ensure, refresh, markStale, changed]);

  return <OverviewContext.Provider value={store}>{children}</OverviewContext.Provider>;
}

function useOverviewStore(): OverviewStore {
  const store = useContext(OverviewContext);
  if (!store) throw new Error('useOverview needs an OverviewProvider above it.');
  return store;
}

export function useOverview(): Pick<OverviewStore, 'load' | 'refresh'> {
  const { load, ensure, refresh } = useOverviewStore();
  useFocusEffect(
    useCallback(() => {
      ensure();
    }, [ensure]),
  );
  return { load, refresh };
}

export function useMarkOverviewStale(): () => void {
  return useOverviewStore().markStale;
}

/** After the app saves a change: reads the overview again, so every tab shows it. */
export function useOverviewChanged(): () => Promise<void> {
  return useOverviewStore().changed;
}
