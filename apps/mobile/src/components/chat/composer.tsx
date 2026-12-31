import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AttachButton } from '@/components/chat/attach-button';
import { Glass } from '@/components/glass';
import { SymbolView } from '@/components/symbol';
import { usePalette } from '@/lib/use-palette';

/** The server's limit. */
const MAX_CHARS = 2000;

/**
 * The box holds its own text: writing it back on every keystroke drops fast typing. Changing `defaultValue`
 * puts words in, which iOS takes as new text with the cursor at the end.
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
      // Reset, so filling in the same words again still changes defaultValue.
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

/** `onSend` calls `sent` once the words are on their way. Until then they stay in the box. */
type Props = { draft: ReturnType<typeof useDraft>; locked: boolean; onSend: (text: string, sent: () => void) => void; onPhoto: (uri: string) => void };

export function Composer({ draft, locked, onSend, onPhoto }: Props) {
  const palette = usePalette();
  const { text, start, box } = draft;
  const ready = !locked && text.trim().length > 0;
  const send = () => {
    if (ready) onSend(text.trim(), draft.clear);
  };
  return (
    <Glass style={styles.box}>
      <AttachButton locked={locked} onPhoto={onPhoto} />
      {/* On iPhone a multiline TextInput doesn't grow as words are typed, so an unseen copy of them sets the height. */}
      <View style={styles.words}>
        <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.type, styles.copy]}>
          {`${text}\u200B`}
        </Text>
        <TextInput
          ref={box}
          style={[styles.type, StyleSheet.absoluteFill, { color: palette.ink }]}
          defaultValue={start}
          onChangeText={draft.typed}
          onSubmitEditing={send}
          submitBehavior="submit"
          returnKeyType="send"
          enablesReturnKeyAutomatically
          placeholder="Tell Alfred about a payment…"
          placeholderTextColor={palette.muted}
          multiline
          maxLength={MAX_CHARS}
          accessibilityLabel="Message Alfred"
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send"
        accessibilityState={{ disabled: !ready }}
        disabled={!ready}
        onPress={send}
        style={({ pressed }) => [styles.send, { backgroundColor: palette.accent, opacity: locked ? 0.45 : pressed ? 0.7 : 1 }]}>
        <SymbolView name="paperplane" size={19} tintColor={palette.accentInk} />
      </Pressable>
    </Glass>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'flex-end', minHeight: 56, marginHorizontal: 20, padding: 6, borderRadius: 28 },
  words: { flex: 1, minHeight: 44, maxHeight: 164, overflow: 'hidden' },
  type: { paddingTop: 12, paddingBottom: 12, paddingHorizontal: 2, fontSize: 16, lineHeight: 20 },
  copy: { opacity: 0 },
  send: { width: 44, height: 44, marginLeft: 6, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
