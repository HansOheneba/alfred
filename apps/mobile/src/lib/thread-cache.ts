import { Directory, File, Paths } from 'expo-file-system';

import { API_URL } from '@/lib/config';
import type { ChatMessage } from '@/lib/thread';
import { packCopy, unpackCopy } from '@/lib/thread-copy';

/**
 * Where the thread's copy lives. Expo has no way to keep a file out of iCloud backup, but iOS never backs up
 * the Caches folder, and only this app can read it. iOS may empty it when space runs out, which costs one slower open.
 */
const file = () => new File(Paths.cache, 'alfred-thread.json');
/** Set while someone is signed in, so a save that finishes after they leave can't bring the copy back. */
let openFor: string | null = null;

/** These never throw: without the copy the conversation just loads the slower way. */
export function openThreadCopy(ownerId: string): ChatMessage[] {
  openFor = ownerId;
  try {
    return file().exists ? unpackCopy(file().textSync(), ownerId, API_URL) : [];
  } catch {
    return [];
  }
}

export function keepThreadCopy(ownerId: string, messages: ChatMessage[]): void {
  if (openFor !== ownerId) return;
  try {
    file().writeSync(packCopy(ownerId, API_URL, messages));
  } catch {
    // Nothing kept this time.
  }
}

export function deleteQuietly(kept: File | Directory): void {
  try {
    if (kept.exists) kept.delete();
  } catch {
    // Already gone, or iOS will clear it with the rest of the Caches folder.
  }
}

/** On signing out: the copy, and any photo still waiting to be sent. */
export function forgetThread(): void {
  openFor = null;
  [file(), new Directory(Paths.cache, 'ImagePicker'), new Directory(Paths.cache, 'ImageManipulator')].forEach(deleteQuietly);
}
