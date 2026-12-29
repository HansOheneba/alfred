/** No React Native, so the root vitest suite can test it. */
import { tabFor } from './app-link';

/** 'off' also covers never having been asked. 'blocked' can only be undone in the iPhone's Settings. */
export type PushState = 'allowed' | 'off' | 'blocked';
export type PushPermission = 'granted' | 'denied' | 'undetermined';
/** connected is false when they said yes but Alfred couldn't save this phone yet. It tries again when the app opens. */
export type PushResult = { state: PushState; connected: boolean };

export type PushParts = {
  permission: () => Promise<PushPermission>;
  ask: () => Promise<PushPermission>;
  token: () => Promise<string>;
  /** Stops Apple delivering to this phone, even when Alfred's server can't be reached. */
  unregister: () => Promise<void>;
  /** Takes down shown notifications and the number on the icon. */
  clear: () => Promise<void>;
  newId: () => string;
  store: { get: (key: string) => Promise<string | null>; set: (key: string, value: string) => Promise<void>; remove: (key: string) => Promise<void> };
  /** True when Alfred saved it. */
  request: (method: 'POST' | 'DELETE', ownerId: string, body: object) => Promise<boolean>;
  environment: 'production' | 'sandbox';
};

const INSTALL = 'alfred.push.install';
const choice = (ownerId: string) => `alfred.push.on.${ownerId}`;

export function createPush(parts: PushParts) {
  let connected: string | null = null;
  let line: Promise<unknown> = Promise.resolve();

  /** One at a time, so signing out waits for a phone that's still being saved, then removes it. */
  function inTurn<T>(job: () => Promise<T>): Promise<T> {
    const run = line.then(job);
    line = run.catch(() => undefined);
    return run;
  }

  async function state(ownerId: string): Promise<PushState> {
    const [permission, on] = await Promise.all([parts.permission(), parts.store.get(choice(ownerId))]);
    if (permission === 'denied') return 'blocked';
    return permission === 'granted' && on ? 'allowed' : 'off';
  }

  async function connect(ownerId: string, known?: string): Promise<boolean> {
    try {
      const token = known ?? (await parts.token());
      if (connected === `${ownerId}:${token}`) return true;
      let installId = await parts.store.get(INSTALL);
      if (!installId) {
        installId = parts.newId();
        await parts.store.set(INSTALL, installId);
      }
      const saved = await parts.request('POST', ownerId, { installId, token, environment: parts.environment });
      connected = saved ? `${ownerId}:${token}` : null;
      return saved;
    } catch {
      return false;
    }
  }

  async function disconnect(ownerId: string | null): Promise<void> {
    connected = null;
    const installId = ownerId && (await parts.store.get(INSTALL).catch(() => null));
    if (ownerId && installId) await parts.request('DELETE', ownerId, { installId }).catch(() => false);
    await parts.unregister().catch(() => undefined);
    await parts.clear().catch(() => undefined);
  }

  return {
    state,
    turnOn: (ownerId: string): Promise<PushResult> =>
      inTurn(async () => {
        if ((await parts.permission()) === 'undetermined') await parts.ask();
        await parts.store.set(choice(ownerId), '1');
        const now = await state(ownerId);
        return { state: now, connected: now === 'allowed' && (await connect(ownerId)) };
      }),
    turnOff: (ownerId: string): Promise<PushResult> =>
      inTurn(async () => {
        await parts.store.remove(choice(ownerId));
        await disconnect(ownerId);
        return { state: await state(ownerId), connected: false };
      }),
    /** Safe to call often: it only reaches the server when something changed. */
    refresh: (ownerId: string, token?: string): Promise<PushResult> =>
      inTurn(async () => {
        const now = await state(ownerId);
        return { state: now, connected: now === 'allowed' && (await connect(ownerId, token)) };
      }),
    leave: (ownerId: string | null): Promise<void> => inTurn(() => disconnect(ownerId)),
  };
}

/** The tab a tapped notification opens. Anything unknown opens Chat. */
export function tabForPush(data: unknown): NonNullable<ReturnType<typeof tabFor>> {
  const path = (data as { path?: unknown } | null | undefined)?.path;
  return (typeof path === 'string' && tabFor(path)) || '/';
}
