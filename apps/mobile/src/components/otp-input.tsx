import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { Animated, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { usePalette } from '@/lib/use-palette';

/** Digits in an email code. Must match lib/auth/email-otp.ts EMAIL_OTP_LENGTH and Supabase's "Email OTP Length". */
export const OTP_LENGTH = 6;

type Props = {
  ref: RefObject<ComponentRef<typeof TextInput> | null>;
  onChange: (code: string) => void;
  /** Called once the last digit is in, typed, pasted or filled from the email. */
  onComplete: (code: string) => void;
  editable: boolean;
  invalid?: boolean;
};

/**
 * The code as six boxes, like the web app's. One hidden field does the typing, so
 * paste and iOS's "From Mail" code suggestion still work; the boxes only show it.
 */
export function OtpInput({ ref, onChange, onComplete, editable, invalid = false }: Props) {
  const palette = usePalette();
  const [code, setCode] = useState('');
  const [focused, setFocused] = useState(false);
  const [caret] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!focused) return;
    const blink = Animated.loop(
      Animated.sequence([
        Animated.timing(caret, { toValue: 0, duration: 500, delay: 300, useNativeDriver: true }),
        Animated.timing(caret, { toValue: 1, duration: 500, useNativeDriver: true }),
      ]),
    );
    blink.start();
    return () => blink.stop();
  }, [focused, caret]);

  const active = Math.min(code.length, OTP_LENGTH - 1);

  return (
    <Pressable onPress={() => ref.current?.focus()} accessible={false}>
      <View style={styles.row}>
        {Array.from({ length: OTP_LENGTH }, (_, index) => {
          const isActive = focused && index === active;
          const digit = code[index];
          return (
            <View
              key={index}
              style={[
                styles.box,
                { backgroundColor: palette.surface2, borderColor: palette.line },
                isActive && { borderColor: palette.accent, borderWidth: 2, backgroundColor: palette.surface },
                invalid && { borderColor: '#d92d20' },
              ]}>
              {digit ? (
                <Text style={[styles.digit, { color: palette.ink }]}>{digit}</Text>
              ) : isActive ? (
                <Animated.View style={[styles.caret, { backgroundColor: palette.accent, opacity: caret }]} />
              ) : null}
            </View>
          );
        })}
      </View>
      <TextInput
        ref={ref}
        style={styles.hidden}
        onChangeText={(text) => {
          const digits = text.replace(/\D/g, '').slice(0, OTP_LENGTH);
          setCode(digits);
          onChange(digits);
          if (digits.length === OTP_LENGTH) onComplete(digits);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        maxLength={OTP_LENGTH}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        editable={editable}
        caretHidden
        accessibilityLabel={`Sign-in code, ${OTP_LENGTH} digits`}
        accessibilityValue={{ text: code ? code.split('').join(' ') : 'empty' }}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  box: {
    flex: 1,
    aspectRatio: 0.86,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: { fontSize: 26, fontWeight: '600', fontVariant: ['tabular-nums'] },
  caret: { width: 2, height: 28, borderRadius: 1 },
  // Covers the boxes so a tap lands in the field, but draws nothing.
  hidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.015, color: 'transparent' },
});
