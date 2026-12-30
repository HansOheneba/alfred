import type { SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Disc } from '@/components/settings/rows';
import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

export function EmptyState({ art, title, text, children }: { art: ReactNode; title: string; text?: string | null; children?: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.page}>
      {art}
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

export function QuietEmpty({ icon, text }: { icon: SFSymbol; text: string }) {
  const palette = usePalette();
  return (
    <View accessible accessibilityLabel={text} style={styles.quiet}>
      <Disc icon={icon} size={48} />
      <Text style={[styles.text, { color: palette.muted }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 28, paddingBottom: 30 },
  words: { alignItems: 'center', gap: 6, paddingHorizontal: Spacing.three },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', textAlign: 'center' },
  text: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  buttons: { alignSelf: 'stretch', gap: Spacing.two, paddingHorizontal: Spacing.four },
  quiet: { alignItems: 'center', gap: 10, paddingVertical: Spacing.four },
});
