import { useCallback, useEffect, useRef, useState } from 'react';

import { openSetup } from '@/components/automation/progress';
import { useLoggingTrouble } from '@/components/automation/trouble';
import { apiFetch } from '@/lib/api';
import { automationFits, automationStatus } from '@/lib/automation-view';
import { useOverviewChanged } from '@/lib/overview';
import { applyChange, loggingValue, type AppSettings, type Change } from '@/lib/settings-view';
import { failed, write, type WriteResult } from '@/lib/write';

type Load = { status: 'loading' } | { status: 'ready'; settings: AppSettings } | { status: 'error'; text: string };

async function readSettings(): Promise<Exclude<Load, { status: 'loading' }>> {
  try {
    const response = await apiFetch('/api/settings');
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string; settings?: AppSettings };
    if (!response.ok || !body.ok || !body.settings) return { status: 'error', text: body.text || 'Settings could not be loaded.' };
    return { status: 'ready', settings: body.settings };
  } catch {
    return { status: 'error', text: 'Alfred could not reach the server.' };
  }
}

async function send(change: Change): Promise<WriteResult<{ settings?: AppSettings }>> {
  if (change.kind === 'patch') return write('/api/settings', 'PATCH', change.patch, 'Couldn’t save');
  return write('/api/settings/reminders', 'POST', { [change.key]: change.on }, 'Couldn’t save');
}

/** Changes show at once and are saved one after another. One that fails is undone, with a reason in `problem`. */
export function useSettings() {
  const overviewChanged = useOverviewChanged();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [waiting, setWaiting] = useState<Change[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const line = useRef<Promise<unknown>>(Promise.resolve());

  const read = useCallback(
    () =>
      readSettings().then((next) => {
        setLoad((current) => (next.status === 'error' && current.status === 'ready' ? current : next));
        if (next.status === 'error') setProblem(next.text);
      }),
    [],
  );
  useEffect(() => void read(), [read]);

  const refresh = async () => {
    setProblem(null);
    setRefreshing(true);
    await line.current;
    await read();
    setRefreshing(false);
  };

  const save = (change: Change): Promise<boolean> => {
    setProblem(null);
    setWaiting((current) => [...current, change]);
    const run = line.current.then(async () => {
      const result = await send(change);
      if (result.ok) {
        const saved = result.body.settings;
        setLoad((current) => (current.status === 'ready' ? { status: 'ready', settings: saved ?? applyChange(current.settings, change) } : current));
        if (change.kind === 'patch' && change.patch.currency) void overviewChanged();
      } else {
        failed();
        setProblem(result.text);
      }
      setWaiting((current) => current.filter((item) => item !== change));
      return result.ok;
    });
    line.current = run;
    return run;
  };

  const settings = load.status === 'ready' ? waiting.reduce(applyChange, load.settings) : null;
  return { load, settings, saving: waiting.length > 0, refreshing, refresh, problem, clearProblem: () => setProblem(null), save, reread: read };
}

/** null hides the row. It's empty until it's known, so the rows under it don't move. */
export function useLoggingValue(ownerId: string, currency: string | undefined): { value: string | null; reread: () => void } {
  const { read } = useLoggingTrouble();
  const [value, setValue] = useState<string | null | undefined>();
  const reread = useCallback(() => {
    if (!currency) return;
    void read(currency).then(({ server, phone }) => {
      if (server.ok) setValue(loggingValue(automationStatus(server.body, phone, openSetup(ownerId), currency)));
      else if (server.missing) setValue(null);
    });
  }, [ownerId, currency, read]);
  useEffect(() => reread(), [reread]);
  return { value: value === undefined ? (currency && automationFits(currency) ? '' : null) : value, reread };
}
