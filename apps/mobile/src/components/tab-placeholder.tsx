import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

/** Stands in for a tab until its real screen is built. */
export function TabPlaceholder({ title, note }: { title: string; note: string }) {
  const palette = usePalette();
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: palette.bg }}
      contentContainerStyle={styles.content}>
      <View style={[styles.card, { backgroundColor: palette.accentSoft, borderColor: palette.line }]}>
        <Text style={[styles.title, { color: palette.ink }]}>{title}</Text>
        <Text style={[styles.note, { color: palette.muted }]}>{note}</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: Spacing.four, gap: Spacing.two },
  title: { fontSize: 20, fontWeight: '600' },
  note: { fontSize: 15, lineHeight: 21 },
});
