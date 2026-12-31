import { reloadAppAsync } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { Share } from 'react-native';

import { forgetSetup } from '@/components/automation/progress';
import { forgetTrouble } from '@/components/automation/trouble';
import { exportName, type Leaving } from '@/lib/account-view';
import { apiFetch } from '@/lib/api';
import { clearKey } from '@/lib/automation';
import { leavePush } from '@/lib/push';
import { startScreen } from '@/lib/start-screen';
import { supabase } from '@/lib/supabase';
import { deleteQuietly, forgetThread } from '@/lib/thread-cache';
import { write, type WriteResult } from '@/lib/write';

const exports = () => new Directory(Paths.cache, 'alfred-export');

/** Everything kept here for this person. Appearance stays: it belongs to the phone. */
async function forgetPerson(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  await Promise.allSettled([data.session && leavePush(data.session.user.id), clearKey()]);
  startScreen.forget();
  forgetSetup();
  if (data.session) forgetTrouble(data.session.user.id);
  forgetThread();
  deleteQuietly(exports());
}

async function signOut(): Promise<WriteResult<object>> {
  await forgetPerson();
  await supabase.auth.signOut({ scope: 'local' });
  return { ok: true, body: {} };
}

export async function leave(leaving: Leaving): Promise<WriteResult<object>> {
  if (leaving === 'sign-out') return signOut();
  if (leaving === 'delete-data') {
    const deleted = await write('/api/account/data', 'DELETE', undefined, 'Your data could not be deleted. Nothing was changed, so try again.');
    if (!deleted.ok) return deleted;
    forgetThread();
    // Every tab still holds what was deleted, so the app starts over, as the web page does.
    await reloadAppAsync('Data deleted');
    return deleted;
  }
  const closed = await write('/api/account', 'DELETE', undefined, 'Your account couldn’t be closed. Try again.');
  return closed.ok ? signOut() : closed;
}

/** Hands the zip to the share sheet, then removes this phone's copy. */
export async function shareExport(): Promise<WriteResult<object>> {
  const fallback = 'Your data couldn’t be prepared. Try again.';
  try {
    const response = await apiFetch('/api/account/export');
    if (!response.ok) return { ok: false, text: fallback };
    const folder = exports();
    folder.create({ intermediates: true, idempotent: true });
    const file = new File(folder, exportName(new Date()));
    file.writeSync(new Uint8Array(await response.arrayBuffer()));
    await Share.share({ url: file.uri });
    return { ok: true, body: {} };
  } catch {
    return { ok: false, text: fallback };
  } finally {
    deleteQuietly(exports());
  }
}
