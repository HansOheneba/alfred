import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { RoundButton } from '@/components/round-button';
import { Corners, Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

export function useSheet<T>() {
  const [sheet, setSheet] = useState<{ item: T; open: boolean } | null>(null);
  return {
    item: sheet?.item ?? null,
    open: sheet?.open ?? false,
    show: (item: T) => setSheet({ item, open: true }),
    update: (item: T) => setSheet((current) => (current ? { ...current, item } : null)),
    close: () => setSheet((current) => (current ? { ...current, open: false } : null)),
    dismissed: () => setSheet(null),
  };
}

export type SheetHandle<T> = ReturnType<typeof useSheet<T>>;

export type SheetAction = { title: string; onPress: () => void; disabled?: boolean; busy?: boolean };

/** A full-height page over the tabs. `leading` replaces Close; one titled Back shows a back arrow. */
export function Sheet({ open, title, onClose, onDismissed, leading, trailing, footer, children }: {
  open: boolean;
  title: string;
  onClose: () => void;
  onDismissed: () => void;
  leading?: SheetAction;
  trailing?: SheetAction;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const first = leading ?? { title: 'Close', onPress: onClose };
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onDismiss={onDismissed}>
      <View style={[styles.sheet, { backgroundColor: palette.sheet }]}>
        <View style={styles.header}>
          <View style={styles.side}>
            <RoundButton icon={first.title === 'Back' ? 'chevron.left' : 'xmark'} label={first.title} onPress={first.onPress} disabled={first.disabled} />
          </View>
          <Text numberOfLines={1} accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
            {title}
          </Text>
          <View style={[styles.side, styles.end]}>{trailing ? <TextAction action={trailing} /> : null}</View>
        </View>
        <ScrollView
          contentContainerStyle={[styles.content, !footer && { paddingBottom: insets.bottom + Spacing.three }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets>
          {children}
        </ScrollView>
        {footer ? <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Spacing.three) }]}>{footer}</View> : null}
      </View>
    </Modal>
  );
}

/** A short panel floating at the bottom of the screen. */
export function BottomSheet({ open, title, onClose, onDismissed, trailing, right, children }: {
  open: boolean;
  title: string;
  onClose: () => void;
  onDismissed?: () => void;
  trailing?: SheetAction | null;
  /** Takes the place of `trailing`. */
  right?: ReactNode;
  children: ReactNode;
}) {
  const palette = usePalette();
  const action = trailing === undefined ? { title: 'Done', onPress: onClose } : trailing;
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} onDismiss={onDismissed}>
      <View style={styles.over}>
        <Pressable accessibilityLabel="Close" style={[StyleSheet.absoluteFill, { backgroundColor: palette.scrim }]} onPress={onClose} />
        <Animated.View entering={SlideInDown.duration(280)} accessibilityViewIsModal style={[styles.panel, { backgroundColor: palette.sheet }]}>
          <View style={styles.panelHead}>
            <Text accessibilityRole="header" style={[styles.panelTitle, { color: palette.ink }]}>
              {title}
            </Text>
            {right ?? (action ? <TextAction action={action} /> : null)}
          </View>
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

export function ConfirmSheet({ open, title, text, confirm, cancel = 'Cancel', onConfirm, onClose, onDismissed, busy = false, problem }: {
  open: boolean;
  title: string;
  text: string;
  confirm: string;
  cancel?: string;
  onConfirm: () => void;
  onClose: () => void;
  onDismissed?: () => void;
  busy?: boolean;
  problem?: string | null;
}) {
  const palette = usePalette();
  return (
    <BottomSheet open={open} title={title} onClose={onClose} onDismissed={onDismissed} trailing={null}>
      <Text style={[styles.text, { color: palette.muted }]}>{text}</Text>
      {problem ? (
        <Text accessibilityRole="alert" style={[styles.text, { color: palette.danger }]}>
          {problem}
        </Text>
      ) : null}
      <View style={styles.choices}>
        <Button title={confirm} kind="danger" busy={busy} onPress={onConfirm} />
        <Button title={cancel} kind="secondary" disabled={busy} onPress={onClose} />
      </View>
    </BottomSheet>
  );
}

function TextAction({ action }: { action: SheetAction }) {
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
        <Text style={[styles.action, { color: palette.accent }]}>{action.title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingTop: 12, paddingBottom: 14 },
  side: { minWidth: 72, alignItems: 'flex-start' },
  end: { alignItems: 'flex-end' },
  title: { flex: 1, fontSize: 17, fontWeight: '600', textAlign: 'center' },
  action: { fontSize: 17, fontWeight: '600' },
  content: { paddingHorizontal: Spacing.three, gap: 20 },
  footer: { paddingHorizontal: Spacing.three, paddingTop: 12, gap: Spacing.two },
  over: { flex: 1, justifyContent: 'flex-end', padding: Spacing.two },
  panel: { borderRadius: Corners.sheet, borderCurve: 'continuous', paddingHorizontal: 22, paddingTop: Spacing.three, paddingBottom: 22, gap: Spacing.two },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  panelTitle: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  text: { fontSize: 15, lineHeight: 21 },
  choices: { gap: Spacing.two, paddingTop: Spacing.two },
});
