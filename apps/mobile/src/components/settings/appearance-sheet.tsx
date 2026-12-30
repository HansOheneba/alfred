import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@/components/money/sheet';
import { Colors, Corners } from '@/constants/theme';
import { pickAppearance, useAppearanceChoice } from '@/lib/appearance';
import { APPEARANCES } from '@/lib/settings-view';
import { usePalette } from '@/lib/use-palette';

export function AppearanceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const palette = usePalette();
  const choice = useAppearanceChoice();
  return (
    <BottomSheet open={open} title="Appearance" onClose={onClose}>
      <View accessibilityRole="radiogroup" style={styles.choices}>
        {APPEARANCES.map(({ value, label }) => {
          const on = value === choice;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: on }}
              onPress={() => {
                if (on) return;
                void Haptics.selectionAsync();
                pickAppearance(value);
              }}
              style={({ pressed }) => [styles.choice, { opacity: pressed ? 0.7 : 1 }]}>
              <View style={[styles.ring, { borderColor: on ? palette.accent : 'transparent' }]}>
                <View style={[styles.frame, { borderColor: palette.lineStrong }]}>
                  {value === 'dark' ? null : <Page look="light" />}
                  {value === 'light' ? null : (
                    <View style={[StyleSheet.absoluteFill, value === 'auto' && styles.half]}>
                      <View style={value === 'auto' ? styles.shifted : styles.whole}>
                        <Page look="dark" />
                      </View>
                    </View>
                  )}
                </View>
              </View>
              <Text style={[styles.label, on && styles.strong, { color: palette.ink }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
}

function Page({ look }: { look: 'light' | 'dark' }) {
  const colors = Colors[look];
  return (
    <View style={[styles.page, { backgroundColor: colors.bg }]}>
      <View style={[styles.bar, styles.title, { backgroundColor: colors.ink }]} />
      <View style={[styles.box, { backgroundColor: colors.surface2 }]} />
      <View style={[styles.bar, { backgroundColor: colors.lineStrong }]} />
      <View style={[styles.bar, styles.short, { backgroundColor: colors.lineStrong }]} />
      <View style={[styles.button, { backgroundColor: colors.accent }]} />
    </View>
  );
}

const WIDTH = 76;

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', paddingTop: 6 },
  choice: { flex: 1, alignItems: 'center', gap: 10 },
  ring: { borderWidth: 2, borderRadius: Corners.inner + 6, borderCurve: 'continuous', padding: 4 },
  frame: { width: WIDTH, height: 120, borderRadius: Corners.inner, borderCurve: 'continuous', borderWidth: 1, overflow: 'hidden' },
  whole: { flex: 1 },
  half: { left: '50%', overflow: 'hidden' },
  shifted: { position: 'absolute', top: 0, bottom: 0, right: 0, width: WIDTH - 2 },
  page: { flex: 1, paddingHorizontal: 9, paddingTop: 11, gap: 6 },
  bar: { height: 6, borderRadius: 3 },
  title: { width: 29, height: 7 },
  box: { height: 34, borderRadius: 8 },
  short: { width: 39 },
  button: { height: 14, borderRadius: 7, marginTop: 5 },
  label: { fontSize: 15, lineHeight: 20 },
  strong: { fontWeight: '600' },
});
