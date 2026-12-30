import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

type Note = { text: string; tone: 'good' | 'bad' | 'plain' };

export function Labelled({ label, children }: { label: string; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: palette.muted }]}>{label}</Text>
      {children}
    </View>
  );
}

export function Field({ label, note, right, ...input }: TextInputProps & { label: string; note?: Note | null; right?: ReactNode }) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const color = { good: palette.income, bad: palette.danger, plain: palette.muted }[note?.tone ?? 'plain'];
  return (
    <Labelled label={label}>
      <View style={[styles.box, { backgroundColor: palette.surface2, borderColor: note?.tone === 'bad' ? palette.danger : focused ? palette.accent : 'transparent' }]}>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          {...input}
          accessibilityLabel={label}
          placeholderTextColor={palette.muted}
          selectionColor={palette.accent}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: palette.ink }]}
        />
        {right}
      </View>
      {note ? (
        <View style={styles.note}>
          {note.tone === 'good' ? <SymbolView name="checkmark" size={12} weight="semibold" tintColor={color} /> : null}
          <Text accessibilityRole={note.tone === 'bad' ? 'alert' : undefined} style={[styles.noteText, { color }]}>
            {note.text}
          </Text>
        </View>
      ) : null}
    </Labelled>
  );
}

export function SecretField(props: TextInputProps & { label: string; note?: Note | null }) {
  const palette = usePalette();
  const [shown, setShown] = useState(false);
  return (
    <Field
      {...props}
      secureTextEntry={!shown}
      textContentType="newPassword"
      autoComplete="new-password"
      right={
        <Pressable accessibilityRole="button" accessibilityLabel={`${shown ? 'Hide' : 'Show'} ${props.label.toLowerCase()}`} hitSlop={14} onPress={() => setShown(!shown)}>
          <Text style={[styles.show, { color: palette.accent }]}>{shown ? 'Hide' : 'Show'}</Text>
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 14, lineHeight: 19, fontWeight: '500', paddingHorizontal: 4 },
  box: { minHeight: 52, borderRadius: Corners.pill, borderWidth: 2, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  input: { flex: 1, minHeight: 48, fontSize: 17 },
  show: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  noteText: { flexShrink: 1, fontSize: 14, lineHeight: 19 },
});
