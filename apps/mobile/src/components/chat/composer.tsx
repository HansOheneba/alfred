import { SymbolView } from 'expo-symbols';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { PhotoButton } from '@/components/chat/photo-button';
import { usePalette } from '@/lib/use-palette';

/** As many characters as the server takes. */
const MAX_CHARS = 2000;

/**
 * The words being written. The box holds its own text and React only reads it: writing it back on every keystroke
 * drops fast typing. Words are put in by changing what it starts with, which iOS takes as new text with the cursor at the end.
 */
export function useDraft() {
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  const [start, setStart] = useState('');
  return {
    text,
    start,
    box,
    typed(words: string) {
      setText(words);
      // Emptied by hand: the same words can be put in again.
      if (!words) setStart('');
    },
    fill(words: string) {
      setText(words);
      setStart(words);
      box.current?.focus();
    },
    clear() {
      setText('');
      setStart('');
      box.current?.clear();
    },
  };
}

type Props = { draft: ReturnType<typeof useDraft>; locked: boolean; onSend: (text: string) => void; onPhoto: (uri: string) => void; onFocus: (focused: boolean) => void };

/** The message box: a rounded field with a photo button and Send inside it. Return sends too, as on the web. */
export function Composer({ draft, locked, onSend, onPhoto, onFocus }: Props) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const { text, start, box } = draft;
  const ready = !locked && text.trim().length > 0;
  const focus = (on: boolean) => () => {
    setFocused(on);
    onFocus(on);
  };
  const send = () => {
    if (!ready) return;
    draft.clear();
    onSend(text.trim());
  };
  return (
    <View style={[styles.box, { backgroundColor: palette.bg, borderColor: focused ? palette.accent : palette.line, boxShadow: `0 6px 14px -8px rgba(18, 15, 26, 0.2)${focused ? `, 0 0 0 3px ${palette.accentSoft}` : ''}` }]}>
      <PhotoButton locked={locked} onPhoto={onPhoto} />
      <TextInput
        ref={box}
        style={[styles.input, { color: palette.ink }]}
        defaultValue={start}
        onChangeText={draft.typed}
        onFocus={focus(true)}
        onBlur={focus(false)}
        onSubmitEditing={send}
        submitBehavior="submit"
        returnKeyType="send"
        enablesReturnKeyAutomatically
        placeholder="Tell Alfred about a payment…"
        placeholderTextColor={palette.faint}
        multiline
        maxLength={MAX_CHARS}
        accessibilityLabel="Message Alfred"
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send"
        accessibilityState={{ disabled: !ready }}
        disabled={!ready}
        onPress={send}
        style={({ pressed }) => [styles.round, { backgroundColor: palette.accent, opacity: ready ? (pressed ? 0.7 : 1) : 0.45 }]}>
        <SymbolView name="paperplane" size={19} tintColor={palette.accentInk} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginHorizontal: 16, marginTop: 4, marginBottom: 12, padding: 5, borderWidth: 1, borderRadius: 28 },
  input: { flex: 1, minHeight: 44, maxHeight: 136, paddingTop: 12, paddingBottom: 12, fontSize: 16, lineHeight: 20 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
