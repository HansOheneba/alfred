import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { usePalette } from '@/lib/use-palette';

type Props = {
  title: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  kind?: 'primary' | 'secondary' | 'plain' | 'danger';
  /** The smaller size for a card's own buttons. */
  compact?: boolean;
};

/** Alfred's button: a purple fill for the main action, an outline beside it, plain text for the rest. */
export function Button({ title, onPress, busy = false, disabled = false, kind = 'primary', compact = false }: Props) {
  const palette = usePalette();
  const color = { primary: palette.accentInk, secondary: palette.ink, plain: palette.accent, danger: '#d92d20' }[kind];
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        kind === 'primary' && { backgroundColor: palette.accent },
        kind === 'secondary' && [styles.outlined, { backgroundColor: palette.bg, borderColor: palette.lineStrong }],
        compact && styles.compact,
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}>
      {busy ? <ActivityIndicator color={color} /> : <Text style={[styles.label, compact && styles.compactLabel, { color }]}>{title}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  outlined: { borderWidth: 1 },
  compact: { minHeight: 44, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  label: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  compactLabel: { fontSize: 15 },
});
