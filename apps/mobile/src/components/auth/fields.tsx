import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { Corners } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

type InputRef = Ref<ComponentRef<typeof TextInput>>;

function Field({ ref, label, wrong, problem, right, ...input }: TextInputProps & { ref?: InputRef; label: string; wrong: boolean; problem?: string | null; right?: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.field}>
      <Text accessible={false} style={[styles.label, { color: palette.muted }]}>
        {label}
      </Text>
      <View style={[styles.box, { backgroundColor: palette.surface2, borderColor: wrong ? palette.danger : 'transparent' }]}>
        <TextInput {...input} ref={ref} accessibilityLabel={label} placeholderTextColor={palette.muted} selectionColor={palette.accent} style={[styles.input, { color: palette.ink }]} />
        {right}
      </View>
      {problem ? <Text style={[styles.problem, { color: palette.danger }]}>{problem}</Text> : null}
    </View>
  );
}

export function EmailField(props: { value: string; onChangeText: (email: string) => void; onSubmitEditing: () => void; wrong: boolean; problem?: string | null; returnKeyType: 'next' | 'send' }) {
  return (
    <Field
      {...props}
      label="Email"
      placeholder="you@example.com"
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="email"
      textContentType="username"
      keyboardType="email-address"
      submitBehavior="submit"
    />
  );
}

export function PasswordField({ fresh = false, ...props }: {
  ref?: InputRef;
  value: string;
  onChangeText: (password: string) => void;
  onSubmitEditing: () => void;
  autoFocus: boolean;
  wrong: boolean;
  problem?: string | null;
  fresh?: boolean;
}) {
  const palette = usePalette();
  const [shown, setShown] = useState(false);
  return (
    <Field
      {...props}
      label={fresh ? 'New password' : 'Password'}
      secureTextEntry={!shown}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={fresh ? 'new-password' : 'current-password'}
      textContentType={fresh ? 'newPassword' : 'password'}
      returnKeyType="go"
      submitBehavior="submit"
      right={
        <Pressable accessibilityRole="button" accessibilityLabel={shown ? 'Hide password' : 'Show password'} hitSlop={12} onPress={() => setShown(!shown)}>
          <Text style={[styles.show, { color: palette.accent }]}>{shown ? 'Hide' : 'Show'}</Text>
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 14, lineHeight: 19, fontWeight: '500', paddingLeft: 4 },
  box: { minHeight: 52, borderRadius: Corners.pill, borderWidth: 2, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  input: { flex: 1, minHeight: 48, fontSize: 17 },
  show: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  problem: { fontSize: 14, lineHeight: 19, paddingLeft: 4 },
});
