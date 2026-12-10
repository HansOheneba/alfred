import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

/** Closing keeps the item until Modal's onDismiss, after iOS has slid the sheet away, so it doesn't go blank on the way down. */
export function useSheet<T>() {
  const [sheet, setSheet] = useState<{ item: T; open: boolean } | null>(null);
  return {
    item: sheet?.item ?? null,
    open: sheet?.open ?? false,
    show: (item: T) => setSheet({ item, open: true }),
    /** Changes what an open sheet shows; a sheet closed meanwhile stays closed. */
    update: (item: T) => setSheet((current) => (current ? { ...current, item } : null)),
    close: () => setSheet((current) => (current ? { ...current, open: false } : null)),
    dismissed: () => setSheet(null),
  };
}

export type SheetHandle<T> = ReturnType<typeof useSheet<T>>;

export type SheetAction = { title: string; onPress: () => void; disabled?: boolean; busy?: boolean };

/** A page sheet with a title, Done on the right, or Cancel and Save while a form is open. */
export function Sheet({ open, title, onClose, onDismissed, leading, trailing, children }: {
  open: boolean;
  title: string;
  onClose: () => void;
  onDismissed: () => void;
  leading?: SheetAction;
  trailing?: SheetAction;
  children: ReactNode;
}) {
  const palette = usePalette();
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onDismiss={onDismissed}>
      <View style={[styles.sheet, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          {leading ? <HeaderButton action={leading} /> : null}
          <Text numberOfLines={1} accessibilityRole="header" style={[styles.title, leading && styles.centered, { color: palette.ink }]}>
            {title}
          </Text>
          <HeaderButton action={trailing ?? { title: 'Done', onPress: onClose }} strong />
        </View>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets>
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

function HeaderButton({ action, strong = false }: { action: SheetAction; strong?: boolean }) {
  const palette = usePalette();
  const inactive = action.disabled || action.busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!action.busy }}
      disabled={inactive}
      hitSlop={12}
      onPress={action.onPress}
      style={({ pressed }) => ({ opacity: action.disabled ? 0.35 : pressed ? 0.5 : 1 })}>
      {action.busy ? (
        <ActivityIndicator color={palette.accent} accessibilityLabel={action.title} />
      ) : (
        <Text style={[styles.action, strong && styles.strong, { color: palette.accent }]}>{action.title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.three, paddingTop: Spacing.three, paddingBottom: Spacing.two },
  title: { flex: 1, fontSize: 17, fontWeight: '600' },
  centered: { textAlign: 'center' },
  action: { fontSize: 17 },
  strong: { fontWeight: '600' },
  content: { padding: Spacing.three, paddingBottom: Spacing.five, gap: Spacing.four },
});
