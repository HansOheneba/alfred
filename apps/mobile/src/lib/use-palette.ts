import '@/lib/appearance';

import { useColorScheme } from 'react-native';

import { Colors, Tones, type Palette } from '@/constants/theme';

export function usePalette(): Palette {
  return Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

export const useDark = () => useColorScheme() === 'dark';

export function useTones(): (typeof Tones)['light' | 'dark'] {
  return Tones[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
