import { useEffect, useState, type ComponentRef, type Ref } from 'react';
import { Animated, StyleSheet, Text, TextInput, View } from 'react-native';

import { Corners } from '@/constants/theme';
import { motionReduced } from '@/lib/accessibility';
import { CODE_LENGTH, nextCode } from '@/lib/auth-view';
import { usePalette } from '@/lib/use-palette';

type Props = { ref: Ref<ComponentRef<typeof TextInput>>; value: string; onChange: (code: string) => void; refused: boolean };

/** Six boxes over one real field, so pasting and the code iPhone suggests from Mail both land. */
export function OtpInput({ ref, value, onChange, refused }: Props) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const [caret] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!focused || motionReduced()) return;
    const blink = Animated.loop(
      Animated.sequence([
        Animated.timing(caret, { toValue: 0, duration: 500, delay: 300, useNativeDriver: true }),
        Animated.timing(caret, { toValue: 1, duration: 500, useNativeDriver: true }),
      ]),
    );
    blink.start();
    return () => blink.stop();
  }, [focused, caret]);

  return (
    <View>
      <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: CODE_LENGTH }, (_, index) => {
          const active = focused && !refused && index === value.length;
          const border = refused ? palette.danger : active ? palette.accent : 'transparent';
          return (
            <View key={index} style={[styles.box, { backgroundColor: palette.surface2, borderColor: border }]}>
              {value[index] ? (
                <Text maxFontSizeMultiplier={1.4} style={[styles.digit, { color: palette.ink }]}>
                  {value[index]}
                </Text>
              ) : active ? (
                <Animated.View style={[styles.caret, { backgroundColor: palette.accent, opacity: caret }]} />
              ) : null}
            </View>
          );
        })}
      </View>
      <TextInput
        ref={ref}
        style={styles.field}
        value={value}
        onChangeText={(typed) => onChange(nextCode(value, typed, refused))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        autoFocus
        caretHidden
        accessibilityLabel={`Code from your email, ${CODE_LENGTH} digits`}
        accessibilityValue={{ text: value ? value.split('').join(' ') : 'empty' }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  box: { flex: 1, height: 60, borderRadius: Corners.inner, borderCurve: 'continuous', borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  digit: { fontSize: 24, lineHeight: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  caret: { width: 2, height: 26, borderRadius: 1 },
  field: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.015, color: 'transparent' },
});
