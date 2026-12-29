import type { ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton, CloseButton } from '@/components/round-button';
import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

export function FullPage({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>{children}</SafeAreaProvider>
    </Modal>
  );
}

export function Stage({ onBack, onClose, footer, children }: { onBack?: () => void; onClose: () => void; footer: ReactNode; children: ReactNode }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.page, { backgroundColor: palette.bg, paddingTop: insets.top + Spacing.one, paddingBottom: Math.max(insets.bottom, Spacing.three) }]}>
      <View style={styles.head}>{onBack ? <BackButton onPress={onBack} /> : <CloseButton onPress={onClose} />}</View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} alwaysBounceVertical={false}>
        {children}
      </ScrollView>
      <View style={styles.footer}>{footer}</View>
    </View>
  );
}

/** A stage whose content fills the room between the top and the buttons. */
export function FilledStage({ onBack, onClose, footer, children }: { onBack?: () => void; onClose: () => void; footer: ReactNode; children: ReactNode }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.page, { backgroundColor: palette.bg, paddingTop: insets.top + Spacing.one, paddingBottom: Math.max(insets.bottom, Spacing.three) }]}>
      <View style={styles.head}>{onBack ? <BackButton onPress={onBack} /> : <CloseButton onPress={onClose} />}</View>
      <View style={styles.filled}>{children}</View>
      <View style={styles.footer}>{footer}</View>
    </View>
  );
}

export function StageTitle({ title, text }: { title: string; text?: string }) {
  const palette = usePalette();
  return (
    <View style={styles.words}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
        {title}
      </Text>
      {text ? <Text style={[styles.text, { color: palette.muted }]}>{text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  head: { flexDirection: 'row', paddingHorizontal: Spacing.three },
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.three, gap: 20 },
  filled: { flex: 1, paddingHorizontal: Spacing.three, paddingBottom: Spacing.three, gap: 14 },
  footer: { paddingHorizontal: Spacing.three, gap: Spacing.two },
  words: { gap: 6 },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '700' },
  text: { fontSize: 16, lineHeight: 22 },
});
