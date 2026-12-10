import { useColorScheme } from 'react-native';

import { Colors, Tones, type Palette } from '@/constants/theme';

/** The light or dark palette, following the phone's appearance setting. */
export function usePalette(): Palette {
  return Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

/** The category tile colours for the phone's appearance. */
export function useTones(): (typeof Tones)['light' | 'dark'] {
  return Tones[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
