import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { StyleSheet, View, type ViewProps } from 'react-native';

import { usePalette } from '@/lib/use-palette';

export const LIQUID = isLiquidGlassAvailable();

export function Glass({ style, interactive = false, ...rest }: ViewProps & { interactive?: boolean }) {
  const palette = usePalette();
  if (LIQUID) return <GlassView {...rest} isInteractive={interactive} style={[styles.glass, style]} />;
  return <View {...rest} style={[styles.glass, styles.rim, { backgroundColor: palette.glass, borderColor: palette.glassRim }, style]} />;
}

const styles = StyleSheet.create({
  glass: { borderCurve: 'continuous' },
  rim: { borderWidth: StyleSheet.hairlineWidth },
});
