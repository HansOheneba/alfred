import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { usePalette } from '@/lib/use-palette';

type Props = {
  title: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  kind?: 'primary' | 'secondary' | 'plain' | 'danger' | 'remove';
  compact?: boolean;
};

export function Button({ title, onPress, busy = false, disabled = false, kind = 'primary', compact = false }: Props) {
  const palette = usePalette();
  const color = { primary: palette.accentInk, secondary: palette.ink, plain: palette.accent, danger: palette.onDanger, remove: palette.danger }[kind];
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
        kind === 'danger' && { backgroundColor: palette.danger },
        kind === 'secondary' && { backgroundColor: palette.surface2 },
        compact && styles.compact,
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}>
      {busy ? <ActivityIndicator color={color} /> : <Text style={[styles.label, compact && styles.compactLabel, { color }]}>{title}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  compact: { minHeight: 44, borderRadius: 22, paddingHorizontal: 12, paddingVertical: 8 },
  label: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  compactLabel: { fontSize: 15 },
});
