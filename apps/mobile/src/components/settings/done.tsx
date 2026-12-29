import type { ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { SymbolView } from '@/components/symbol';
import { usePalette } from '@/lib/use-palette';

export function Done({ title, children }: { title: string; children?: ReactNode }) {
  const palette = usePalette();
  const { height } = useWindowDimensions();
  return (
    <View accessible accessibilityLiveRegion="polite" style={[styles.done, { paddingTop: height * 0.24 }]}>
      <View style={[styles.tick, { backgroundColor: palette.incomeTint }]}>
        <SymbolView name="checkmark" size={32} weight="medium" tintColor={palette.income} />
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  done: { alignItems: 'center', gap: 6 },
  tick: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700', textAlign: 'center' },
});
