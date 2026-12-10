import { useFocusEffect } from 'expo-router';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

import { apiFetch } from '@/lib/api';
import type { Overview } from '@/lib/overview-view';

/** Where the Dashboard, Activity and Budgets tabs' shared read stands. */
export type OverviewLoad =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; overview: Overview; refreshing: boolean }
  /** The server is rebuilding the financial view (a 202); trying again shortly works. */
  | { status: 'updating'; text: string }
  | { status: 'error'; text: string };

type Settled = { status: 'ready'; overview: Overview } | { status: 'updating'; text: string } | { status: 'error'; text: string };

const UPDATING = 'Alfred is updating your financial view. Please try again shortly.';

/** GET /api/overview: one read for every money tab. */
async function readOverview(): Promise<Settled> {
  try {
    const response = await apiFetch('/api/overview');
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; updating?: boolean; text?: string; overview?: Overview };
    // A 202 counts as ok to fetch, so the updating answer is read first.
    if (body.updating) return { status: 'updating', text: body.text || UPDATING };
    if (!response.ok || !body.ok || !body.overview) return { status: 'error', text: body.text || 'Alfred could not load your finances.' };
    return { status: 'ready', overview: body.overview };
  } catch {
    return { status: 'error', text: 'Alfred could not reach the server.' };
  }
}

type OverviewStore = {
  load: OverviewLoad;
  /** Reads the overview when nothing is loaded yet, the last read failed, or a chat turn changed the books since. */
  ensure: () => void;
  /** Pull to refresh and Try again. */
  refresh: () => Promise<void>;
  /** A chat turn changed the books: the next money tab shown reads them again. */
  markStale: () => void;
};

const OverviewContext = createContext<OverviewStore | null>(null);

/**
 * Holds the overview for the signed-in person. The root layout keys it by who is signed in, so signing
 * out (or in as someone else) starts it empty.
 */
export function OverviewProvider({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<OverviewLoad>({ status: 'idle' });
  const stale = useRef(true);
  const running = useRef<Promise<void> | null>(null);

  const read = useCallback((pulled: boolean) => {
    // A pull while a read is already on its way waits for that one, with the spinner showing.
    if (pulled) setLoad((current) => (current.status === 'ready' ? { ...current, refreshing: true } : current));
    if (running.current) return running.current;
    stale.current = false;
    // What's on screen stays while it reads again; only a first read shows the spinner.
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

  // These stay the same functions as the load changes, so a tab's focus effect doesn't run again on each change.
  const ensure = useCallback(() => {
    if (stale.current) void read(false);
  }, [read]);
  const refresh = useCallback(() => read(true), [read]);
  const markStale = useCallback(() => {
    stale.current = true;
  }, []);
  const store = useMemo<OverviewStore>(() => ({ load, ensure, refresh, markStale }), [load, ensure, refresh, markStale]);

  return <OverviewContext.Provider value={store}>{children}</OverviewContext.Provider>;
}

function useOverviewStore(): OverviewStore {
  const store = useContext(OverviewContext);
  if (!store) throw new Error('useOverview needs an OverviewProvider above it.');
  return store;
}

/** For a money tab: the shared overview, read when the tab is shown and nothing current is loaded. */
export function useOverview(): Omit<OverviewStore, 'ensure' | 'markStale'> {
  const { load, ensure, refresh } = useOverviewStore();
  useFocusEffect(
    useCallback(() => {
      ensure();
    }, [ensure]),
  );
  return { load, refresh };
}

/** For chat: marks the overview out of date after a turn that changed the books. */
export function useMarkOverviewStale(): () => void {
  return useOverviewStore().markStale;
}
