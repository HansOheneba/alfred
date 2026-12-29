import { File, Paths } from 'expo-file-system';

import { packSetup, unpackSetup, type Setup } from '@/lib/automation-view';
import { deleteQuietly } from '@/lib/thread-cache';

const file = () => new File(Paths.document, 'alfred-logging-setup.json');

export function openSetup(ownerId: string): Setup {
  try {
    return file().exists ? unpackSetup(file().textSync(), ownerId) : { step: 'intro' };
  } catch {
    return { step: 'intro' };
  }
}

export function keepSetup(ownerId: string, setup: Setup): void {
  try {
    file().writeSync(packSetup(ownerId, setup));
  } catch {
    // Setup then starts from the beginning the next time it opens.
  }
}

export const forgetSetup = () => deleteQuietly(file());
