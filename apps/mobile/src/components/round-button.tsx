import type { SFSymbol } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { Glass } from '@/components/glass';
import { SymbolView } from '@/components/symbol';
import { usePalette } from '@/lib/use-palette';

type Props = { icon: SFSymbol; label: string; onPress: () => void; shape?: 'round' | 'square'; on?: boolean; color?: string; disabled?: boolean; busy?: boolean };

export function RoundButton({ icon, label, onPress, shape = 'round', on = false, color, disabled = false, busy = false }: Props) {
  const palette = usePalette();
  const ink = on ? palette.accentInk : (color ?? palette.ink);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy, selected: on }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: disabled ? 0.45 : pressed ? 0.7 : 1 })}>
      <Glass interactive style={[styles.button, shape === 'square' && styles.square, on && { backgroundColor: palette.accent }]}>
        {busy ? <ActivityIndicator color={ink} /> : <SymbolView name={icon} size={17} weight="semibold" tintColor={ink} />}
      </Glass>
    </Pressable>
  );
}

export const CloseButton = ({ onPress, color }: { onPress: () => void; color?: string }) => <RoundButton icon="xmark" label="Close" onPress={onPress} color={color} />;
export const BackButton = ({ onPress, color }: { onPress: () => void; color?: string }) => <RoundButton icon="chevron.left" label="Back" onPress={onPress} color={color} />;

const styles = StyleSheet.create({
  button: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  square: { borderRadius: 14 },
});
