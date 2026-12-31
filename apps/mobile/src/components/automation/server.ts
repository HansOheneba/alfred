import { aiAllowed } from '@/lib/ai-permission';
import { apiFetch } from '@/lib/api';
import { automationStatus, clearKey, saveKey } from '@/lib/automation';
import { passIn, type Read } from '@/lib/automation-view';
import type { Answer } from '@/lib/logging-trouble';
import { write, type WriteResult } from '@/lib/write';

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

export const readLogging = () => read<Answer>('/api/bank/automation', 'Automated logging could not be loaded.');
export const readCurrency = async (): Promise<string | null> => {
  const settings = await read<{ settings: { currency: string } }>('/api/settings', '');
  return settings.ok ? settings.body.settings.currency : null;
};
export const readFailedAt = async (): Promise<{ empty: string | null; rejected: string | null }> => {
  const key = await read<{ signals: { lastEmptyAt: string | null; lastRejectedAt: string | null } }>('/api/bank/token', '');
  return key.ok ? { empty: key.body.signals.lastEmptyAt, rejected: key.body.signals.lastRejectedAt } : { empty: null, rejected: null };
};
export const readPhone = () => automationStatus().catch(() => null);

const NOT_CONNECTED = 'Alfred couldn’t connect to your texts. Try again.';

/** Keys this replaces keep working on the server, so an older shortcut goes on logging. */
export async function connect(): Promise<WriteResult<object>> {
  const made = await write<{ token: string; account: string; paste?: string }>('/api/bank/token', 'POST', { replace: true }, NOT_CONNECTED);
  if (!made.ok) return made;
  try {
    await saveKey({ key: made.body.token, account: made.body.account, pass: passIn(made.body.paste), ai: aiAllowed() });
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
