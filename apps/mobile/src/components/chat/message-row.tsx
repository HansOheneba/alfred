import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import type { ChatMessage } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';

/** One message: the person's on the right in purple, Alfred's on the left. A failed one can be tapped to send again. */
export function MessageRow({ message, onRetry, notSaved }: { message: ChatMessage; onRetry: (message: ChatMessage) => void; notSaved: boolean }) {
  const palette = usePalette();
  const mine = message.role === 'user';
  const failed = message.status === 'failed';
  const bubble = (
    <View
      style={[
        styles.bubble,
        mine ? [styles.mine, { backgroundColor: palette.accent }] : [styles.theirs, { backgroundColor: palette.surface2 }],
        message.status === 'sending' && styles.sending,
      ]}>
      <Text selectable style={[styles.text, { color: mine ? '#ffffff' : palette.ink }]}>
        {message.text}
      </Text>
      {notSaved ? <Text style={[styles.meta, { color: palette.muted }]}>Not saved</Text> : null}
    </View>
  );
  return (
    <View style={[styles.row, mine ? styles.rowMine : styles.rowTheirs]}>
      {failed ? (
        <Pressable accessibilityRole="button" accessibilityHint="Sends this message again" onPress={() => onRetry(message)}>
          {bubble}
          <Text style={styles.failed}>Didn’t send. Tap to try again.</Text>
        </Pressable>
      ) : (
        bubble
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: Spacing.three, paddingVertical: 3 },
  rowMine: { alignItems: 'flex-end' },
  rowTheirs: { alignItems: 'flex-start' },
  bubble: { maxWidth: '82%', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { borderBottomRightRadius: 6 },
  theirs: { borderBottomLeftRadius: 6 },
  sending: { opacity: 0.6 },
  text: { fontSize: 17, lineHeight: 23 },
  meta: { fontSize: 13, marginTop: 4 },
  failed: { color: '#d92d20', fontSize: 13, marginTop: 4, textAlign: 'right' },
});
