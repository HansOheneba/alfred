import { requireNativeView } from 'expo';
import type { ColorValue, NativeSyntheticEvent, ViewProps } from 'react-native';

export type GlassTabBarProps = ViewProps & {
  tabs: { label: string; icon?: string; selectedIcon?: string; scale?: number }[];
  /** -1 when none of these tabs is open. */
  selected: number;
  tint: ColorValue;
  ink: ColorValue;
  onSelect: (event: NativeSyntheticEvent<{ index: number }>) => void;
};

export default requireNativeView<GlassTabBarProps>('GlassTabBar');
