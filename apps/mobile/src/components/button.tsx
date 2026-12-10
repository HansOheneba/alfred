import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { usePalette } from '@/lib/use-palette';

type Props = { title: string; onPress: () => void; busy?: boolean; disabled?: boolean; kind?: 'primary' | 'plain' | 'danger' };

/** Alfred's button: a purple fill for the main action, plain text for the rest. */
export function Button({ title, onPress, busy = false, disabled = false, kind = 'primary' }: Props) {
  const palette = usePalette();
  const primary = kind === 'primary';
  const color = primary ? '#ffffff' : kind === 'danger' ? '#d92d20' : palette.accent;
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        primary && { backgroundColor: palette.accent },
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}>
      {busy ? <ActivityIndicator color={color} /> : <Text style={[styles.label, { color }]}>{title}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  label: { fontSize: 17, fontWeight: '600' },
});
