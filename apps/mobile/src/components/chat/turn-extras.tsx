import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { API_URL } from '@/lib/config';
import type { ChatChoice } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';

/** What Alfred is doing right now, from the streamed steps. */
export function LiveStep({ step }: { step: string | null }) {
  const palette = usePalette();
  return (
    <View style={styles.step} accessibilityLiveRegion="polite">
      <ActivityIndicator size="small" color={palette.accent} />
      <Text style={[styles.stepText, { color: palette.muted }]}>{step ?? 'Alfred is thinking…'}</Text>
    </View>
  );
}

/** Confirm and Cancel under the message that's waiting for them. */
export function CardAnswers({ labels, disabled, onAnswer }: { labels: { confirm: string; cancel: string }; disabled: boolean; onAnswer: (decision: 'confirm' | 'cancel') => void }) {
  const palette = usePalette();
  return (
    <View style={styles.answers}>
      <Chip label={labels.confirm} primary disabled={disabled} onPress={() => onAnswer('confirm')} palette={palette} />
      <Chip label={labels.cancel} disabled={disabled} onPress={() => onAnswer('cancel')} palette={palette} />
    </View>
  );
}

/** Alfred's answer buttons. A link opens that page of the web app until the app has it. */
export function Choices({ choices, disabled, onChoose }: { choices: ChatChoice[][]; disabled: boolean; onChoose: (choice: string, label: string) => void }) {
  const palette = usePalette();
  const items = choices.flat();
  if (!items.length) return null;
  return (
    <View style={styles.answers}>
      {items.map((item) => (
        <Chip
          key={item.choice ?? item.href}
          label={item.label}
          disabled={disabled}
          palette={palette}
          onPress={() => (item.choice !== undefined ? onChoose(item.choice, item.label) : void Linking.openURL(`${API_URL}${item.href}`))}
        />
      ))}
    </View>
  );
}

function Chip({ label, primary = false, disabled, onPress, palette }: { label: string; primary?: boolean; disabled: boolean; onPress: () => void; palette: ReturnType<typeof usePalette> }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        primary ? { backgroundColor: palette.accent, borderColor: palette.accent } : { backgroundColor: palette.bg, borderColor: palette.line },
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}>
      <Text style={[styles.chipText, { color: primary ? '#ffffff' : palette.accent }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  stepText: { fontSize: 15 },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  chip: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 8 },
  chipText: { fontSize: 15, fontWeight: '600' },
});
