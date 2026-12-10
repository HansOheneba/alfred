import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

/**
 * What a sheet shows, and whether it's up. Closing keeps the item until iOS has slid the sheet away,
 * so it doesn't go blank on the way down.
 */
export function useSheet<T>() {
  const [sheet, setSheet] = useState<{ item: T; open: boolean } | null>(null);
  return {
    item: sheet?.item ?? null,
    open: sheet?.open ?? false,
    show: (item: T) => setSheet({ item, open: true }),
    close: () => setSheet((current) => (current ? { ...current, open: false } : null)),
    dismissed: () => setSheet(null),
  };
}

/** iOS's page sheet: swipe down or Done to close. */
export function Sheet({ open, title, onClose, onDismissed, children }: { open: boolean; title: string; onClose: () => void; onDismissed: () => void; children: ReactNode }) {
  const palette = usePalette();
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onDismiss={onDismissed}>
      <View style={[styles.sheet, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          <Text numberOfLines={1} accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
            {title}
          </Text>
          <Pressable accessibilityRole="button" hitSlop={12} onPress={onClose} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
            <Text style={[styles.done, { color: palette.accent }]}>Done</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.three, paddingTop: Spacing.three, paddingBottom: Spacing.two },
  title: { flex: 1, fontSize: 17, fontWeight: '600' },
  done: { fontSize: 17, fontWeight: '600' },
  content: { padding: Spacing.three, paddingBottom: Spacing.five, gap: Spacing.four },
});
