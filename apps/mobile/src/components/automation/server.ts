import { apiFetch } from '@/lib/api';
import { automationStatus, clearKey, saveKey } from '@/lib/automation';
import { passIn, type ServerSide } from '@/lib/automation-view';
import { write, type WriteResult } from '@/lib/write';

type Read<T> = { ok: true; body: T } | { ok: false; missing: boolean; text: string };

async function read<T extends object>(path: string, fallback: string): Promise<Read<T>> {
  try {
    const response = await apiFetch(path);
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string } & Partial<T>;
    if (response.ok && body.ok) return { ok: true, body: body as T };
    const missing = response.status === 404 || response.status === 410;
    return { ok: false, missing, text: missing ? 'Automated logging isn’t ready yet.' : fallback };
  } catch {
    return { ok: false, missing: false, text: 'Alfred could not reach the server.' };
  }
}

export const readLogging = () => read<ServerSide>('/api/bank/automation', 'Automated logging could not be loaded.');
export const readCurrency = async (): Promise<string | null> => {
  const settings = await read<{ settings: { currency: string } }>('/api/settings', '');
  return settings.ok ? settings.body.settings.currency : null;
};
export const readPhone = () => automationStatus().catch(() => null);

const NOT_CONNECTED = 'Alfred couldn’t connect to your texts. Try again.';

/** Keys this replaces keep working on the server, so an older shortcut goes on logging. */
export async function connect(): Promise<WriteResult<object>> {
  const made = await write<{ token: string; account: string; paste?: string }>('/api/bank/token', 'POST', { replace: true }, NOT_CONNECTED);
  if (!made.ok) return made;
  try {
    await saveKey({ key: made.body.token, account: made.body.account, pass: passIn(made.body.paste) });
    return { ok: true, body: {} };
  } catch {
    return { ok: false, text: NOT_CONNECTED };
  }
}

/** The phone stops first, so texts stop even when the server can't be reached. */
export async function turnOff(): Promise<WriteResult<object>> {
  const cleared = await clearKey().then(() => true, () => false);
  const told = await write('/api/bank/token', 'DELETE', {}, 'Automated logging could not be turned off.');
  return told.ok && !cleared ? { ok: false, text: 'Automated logging could not be turned off.' } : told;
}
