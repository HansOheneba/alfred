import type { SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SymbolView } from '@/components/symbol';
import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

export function Nothing({ icon, title, text, children }: { icon: SFSymbol; title: string; text: string; children?: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.middle}>
      <View style={[styles.disc, { backgroundColor: palette.surface2 }]}>
        <SymbolView name={icon} size={32} weight="medium" tintColor={palette.muted} />
      </View>
      <View style={styles.words}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
          {title}
        </Text>
        <Text style={[styles.text, { color: palette.muted }]}>{text}</Text>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three, paddingBottom: 40 },
  disc: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  words: { alignItems: 'center', gap: 4 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '600', textAlign: 'center' },
  text: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
});
