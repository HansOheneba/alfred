import { SymbolView } from 'expo-symbols';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';

import { pressKey, shownAmount, type PadKey } from '@/lib/budget-edit';
import { usePalette } from '@/lib/use-palette';

const ROWS: readonly (readonly PadKey[])[] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'delete'],
];
const SPOKEN: Partial<Record<PadKey, string>> = { '.': 'Decimal point', delete: 'Delete' };

export function NumberPad({ value, decimals, below, onChange }: { value: string; decimals: 0 | 2; below: number; onChange: (value: string) => void }) {
  const palette = usePalette();
  const press = (key: PadKey) => {
    const next = pressKey(value, key, decimals);
    if (next === value) return;
    onChange(next);
    AccessibilityInfo.announceForAccessibilityWithOptions(shownAmount(next), { queue: true });
  };
  return (
    <View style={[styles.pad, { backgroundColor: palette.surface2, paddingBottom: Math.max(below, 8) }]}>
      {ROWS.map((keys) => (
        <View key={keys[0]} style={styles.keys}>
          {keys.map((key) =>
            key === '.' && decimals === 0 ? (
              <View key={key} style={styles.key} />
            ) : (
              <Pressable
                key={key}
                accessibilityRole="keyboardkey"
                accessibilityLabel={SPOKEN[key] ?? key}
                onPress={() => press(key)}
                onLongPress={key === 'delete' ? () => press('clear') : undefined}
                style={({ pressed }) => [styles.key, SPOKEN[key] ? null : { backgroundColor: palette.segmentOn }, { opacity: pressed ? 0.5 : 1 }]}>
                {key === 'delete' ? (
                  <SymbolView name="delete.left" size={22} tintColor={palette.ink} />
                ) : (
                  <Text maxFontSizeMultiplier={1.4} style={[styles.digit, { color: palette.ink }]}>
                    {key}
                  </Text>
                )}
              </Pressable>
            ),
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { gap: 7, paddingTop: 8, paddingHorizontal: 8, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderCurve: 'continuous' },
  keys: { flexDirection: 'row', gap: 7 },
  key: { flex: 1, height: 50, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  digit: { fontSize: 25, lineHeight: 30 },
});
