import * as Haptics from 'expo-haptics';
import { Image, type ImageSourcePropType } from 'react-native';

import type { SliderTab } from '@/components/tab-slider';
import { usePalette } from '@/lib/use-palette';

import GlassTabBar from '../../modules/glass-tab-bar';

const fileOf = (icon: SliderTab['icon']['default']) => Image.resolveAssetSource(icon as ImageSourcePropType);

/** Apple's Liquid Glass tab bar. Tap a tab, or slide along the bar and let go. */
export function GlassTabs({ tabs, current, onOpen }: { tabs: readonly SliderTab[]; current: number; onOpen: (name: string) => void }) {
  const palette = usePalette();
  const items = tabs.map(({ label, icon }) => {
    const plain = fileOf(icon.default);
    return { label, icon: plain?.uri, selectedIcon: fileOf(icon.selected)?.uri, scale: plain?.scale };
  });
  return (
    <GlassTabBar
      tabs={items}
      selected={current}
      tint={palette.accent}
      ink={palette.ink}
      onSelect={({ nativeEvent: { index } }) => {
        if (index !== current) void Haptics.selectionAsync();
        onOpen(tabs[index].name);
      }}
      style={{ flex: 1, height: 62 }}
    />
  );
}
