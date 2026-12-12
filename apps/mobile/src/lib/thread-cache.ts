import { Directory, File, Paths } from 'expo-file-system';

import { API_URL } from '@/lib/config';
import type { ChatMessage } from '@/lib/thread';
import { packCopy, unpackCopy } from '@/lib/thread-copy';

/**
 * In Caches because iOS never backs it up to iCloud, and Expo can't exclude a single file. iOS may empty it when
 * space runs out, which costs one slower open.
 */
const file = () => new File(Paths.cache, 'alfred-thread.json');
/** Set while someone is signed in, so a save that finishes after they leave can't bring the copy back. */
let openFor: string | null = null;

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
    // Without a copy, the next open just reads from the server.
  }
}

export function deleteQuietly(kept: File | Directory): void {
  try {
    if (kept.exists) kept.delete();
  } catch {
    // iOS clears Caches in the end.
  }
}

/** On signing out. The two folders are where the photo picker and shrinking leave their files. */
export function forgetThread(): void {
  openFor = null;
  [file(), new Directory(Paths.cache, 'ImagePicker'), new Directory(Paths.cache, 'ImageManipulator')].forEach(deleteQuietly);
}
