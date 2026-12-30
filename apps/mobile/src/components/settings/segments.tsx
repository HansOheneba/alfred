import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Corners } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

export function Segments<T extends string>({ label, choices, value, onPick }: { label: string; choices: readonly { value: T; label: string }[]; value: T; onPick: (value: T) => void }) {
  const palette = usePalette();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.bar, { backgroundColor: palette.surface2 }]}>
      {choices.map((choice) => {
        const on = choice.value === value;
        return (
          <Pressable
            key={choice.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => {
              if (on) return;
              void Haptics.selectionAsync();
              onPick(choice.value);
            }}
            style={({ pressed }) => [styles.choice, on && { backgroundColor: palette.segmentOn }, { opacity: pressed && !on ? 0.5 : 1 }]}>
            <Text numberOfLines={1} style={[styles.label, { color: palette.ink }]}>
              {choice.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 2, padding: 3, borderRadius: Corners.pill, borderCurve: 'continuous' },
  choice: { flex: 1, minHeight: 44, borderRadius: Corners.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
});
