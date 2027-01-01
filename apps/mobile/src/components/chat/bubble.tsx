import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import type { Chat } from '@/lib/chat-store';
import type { ChatMessage } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';
import { firstWords, revealedWords, textBlocks, wordCount } from '@/lib/words';

export function Avatar({ size = 32 }: { size?: number }) {
  return <Image source={require('@/assets/images/alfred.png')} style={{ width: size, height: size }} accessible={false} accessibilityIgnoresInvertColors />;
}

export function AlfredRow({ telegram = false, children }: { telegram?: boolean; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Avatar />
      <View style={styles.column}>
        {telegram ? <TelegramLabel /> : null}
        {children}
      </View>
    </View>
  );
}

export function TelegramLabel() {
  const palette = usePalette();
  return (
    <View style={[styles.telegram, { backgroundColor: palette.accentSoft }]}>
      <SymbolView name="paperplane.fill" size={11} tintColor={palette.accent} />
      <Text style={[styles.telegramText, { color: palette.accent }]}>Telegram</Text>
    </View>
  );
}

/** One VoiceOver element: who said it, then the words. A button in it, the `action`, is another. */
export function Bubble({ said, action, children }: { said: string; action?: ReactNode; children: ReactNode }) {
  const palette = usePalette();
  const words = { accessible: true, accessibilityLabel: `Alfred: ${said}` };
  return (
    <View {...(action ? null : words)} style={[styles.bubble, action ? styles.acting : null, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      {action ? <View {...words}>{children}</View> : children}
      {action}
    </View>
  );
}

export function Words({ text }: { text: string }) {
  const palette = usePalette();
  return (
    <View>
      {textBlocks(text).map((block, index) =>
        block.list ? (
          <View key={index}>
            {block.lines.map((line, item) => (
              <View key={item} style={styles.item}>
                <Text style={[styles.text, { color: palette.ink }]}>•</Text>
                <Text selectable style={[styles.text, styles.itemText, { color: palette.ink }]}>
                  {line}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text key={index} selectable style={[styles.text, { color: palette.ink }]}>
            {block.lines[0]}
          </Text>
        ),
      )}
    </View>
  );
}

export function ArrivingWords({ message: { id, text }, chat }: { message: ChatMessage; chat: Chat }) {
  const [count, setCount] = useState(1);
  useEffect(() => {
    const total = wordCount(text);
    const started = Date.now();
    let frame = requestAnimationFrame(function next() {
      const shown = revealedWords(total, Date.now() - started);
      setCount(shown);
      if (shown < total) frame = requestAnimationFrame(next);
      else chat.revealed(id);
    });
    return () => {
      cancelAnimationFrame(frame);
      // Scrolled away early: the chart and buttons mustn't wait for words no one is watching.
      chat.revealed(id);
    };
  }, [id, text, chat]);
  return <Words text={firstWords(text, count)} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  column: { flex: 1, alignItems: 'flex-start', gap: 12 },
  telegram: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: Corners.pill },
  telegramText: { fontSize: 12, fontWeight: '500' },
  bubble: { maxWidth: 280, paddingHorizontal: 15, paddingVertical: 11, gap: 8, borderWidth: 1, borderRadius: Corners.card, borderCurve: 'continuous', borderBottomLeftRadius: Corners.tail },
  acting: { gap: 12, paddingBottom: 15 },
  item: { flexDirection: 'row', gap: 5 },
  itemText: { flexShrink: 1 },
  text: { fontSize: 16, lineHeight: 22 },
});
