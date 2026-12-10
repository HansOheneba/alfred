import { useColorScheme } from 'react-native';

import { Colors, type Palette } from '@/constants/theme';

/** The light or dark palette, following the phone's appearance setting. */
export function usePalette(): Palette {
  return Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
