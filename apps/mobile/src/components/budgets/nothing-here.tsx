import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Alfred } from '@/components/art/alfred';
import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

export function NothingHere({ title, text, children }: { title: string; text: string | null; children?: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.box}>
      <Alfred size={104} />
      <View style={styles.words}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
          {title}
        </Text>
        {text ? <Text style={[styles.text, { color: palette.muted }]}>{text}</Text> : null}
      </View>
      {children ? <View style={styles.buttons}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingHorizontal: Spacing.four, paddingBottom: 30 },
  words: { alignItems: 'center', gap: 6 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '600', textAlign: 'center' },
  text: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  buttons: { alignSelf: 'stretch', gap: Spacing.two },
});
