import { openingPath } from '@/lib/settings-view';
import { startScreen } from '@/lib/start-screen';

/** Opens the app on the start screen chosen in Settings. */
export const redirectSystemPath = ({ path, initial }: { path: string; initial: boolean }) => (initial ? openingPath(path, startScreen.get()) : path);
