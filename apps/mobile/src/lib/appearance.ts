import { Appearance } from 'react-native';

import { keptChoice } from '@/lib/kept-choice';
import { APPEARANCES, type AppearanceChoice } from '@/lib/settings-view';

const kept = keptChoice<AppearanceChoice>('appearance', APPEARANCES, 'auto');

if (kept.get() !== 'auto') Appearance.setColorScheme(kept.get());

export const useAppearanceChoice = kept.useChoice;

/** iOS restyles every window: pages, sheets, alerts and the keyboard. */
export function pickAppearance(choice: AppearanceChoice): void {
  Appearance.setColorScheme(choice);
  kept.set(choice);
}
