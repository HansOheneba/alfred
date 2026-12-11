import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Chat } from '@/lib/chat-store';
import type { ChatMessage } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';
import { firstWords, revealedWords, textBlocks, wordCount } from '@/lib/words';

export function Avatar({ size = 28 }: { size?: number }) {
  return <Image source={require('@/assets/images/alfred.png')} style={{ width: size, height: size }} accessible={false} accessibilityIgnoresInvertColors />;
}

/** Alfred's side of the thread: his avatar, then whatever he said or sent beside it. */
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

/** Marks a message from when this conversation also ran on Telegram. */
export function TelegramLabel() {
  const palette = usePalette();
  return (
    <View style={[styles.telegram, { backgroundColor: palette.accentSoft }]}>
      <SymbolView name="paperplane.fill" size={11} tintColor={palette.accent} />
      <Text style={[styles.telegramText, { color: palette.accent }]}>Telegram</Text>
    </View>
  );
}

/** VoiceOver reads a bubble as one thing: who said it, then the words. */
export function Bubble({ said, children }: { said: string; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View accessible accessibilityLabel={`Alfred: ${said}`} style={[styles.bubble, { backgroundColor: palette.bg, borderColor: palette.line }]}>
      {children}
    </View>
  );
}

/** Alfred's words, with lines that start "• " as a list. */
export function Words({ text }: { text: string }) {
  const palette = usePalette();
  return (
    <View style={styles.words}>
      {textBlocks(text).map((block, index) =>
        block.list ? (
          <View key={index} style={styles.list}>
            {block.lines.map((line, item) => (
              <View key={item} style={styles.item}>
                <Text style={[styles.text, { color: palette.accent }]}>•</Text>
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

/** A new reply's words, appearing a few at a time. Its chart and buttons follow once they're all showing. */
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
      // Scrolled away before the end: what follows mustn't wait for words no one is watching.
      chat.revealed(id);
    };
  }, [id, text, chat]);
  return <Words text={firstWords(text, count)} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  column: { flex: 1, alignItems: 'flex-start', gap: 12 },
  telegram: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  telegramText: { fontSize: 12, fontWeight: '500' },
  bubble: { maxWidth: '100%', paddingHorizontal: 16, paddingVertical: 12, gap: 8, borderWidth: 1, borderRadius: 18, borderBottomLeftRadius: 6 },
  words: { gap: 8 },
  list: { gap: 6 },
  item: { flexDirection: 'row', gap: 8 },
  itemText: { flexShrink: 1 },
  text: { fontSize: 16, lineHeight: 22 },
});
