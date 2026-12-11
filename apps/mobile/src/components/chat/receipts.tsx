import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, FadeIn, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Card } from '@/components/money/parts';
import { voiceOverOn } from '@/lib/accessibility';
import type { Chat } from '@/lib/chat-store';
import { useLive } from '@/lib/live';
import type { LinePhase } from '@/lib/message-view';
import { money, typedMinor } from '@/lib/money';
import type { SaveReceipt } from '@/lib/thread';
import { UNDO_MS } from '@/lib/undo';
import { usePalette } from '@/lib/use-palette';

/** What a reply saved, one line each. A save from this visit offers Undo while its bar runs out, then reads Saved. */
export function Receipts({ id, items, phase, chat, locked }: { id: string; items: SaveReceipt[]; phase: LinePhase; chat: Chat; locked: boolean }) {
  // A finger on the line holds the countdown, and so does leaving the app.
  const [held, setHeld] = useState(false);
  const hold = () => setHeld(true);
  const release = () => setHeld(false);
  return (
    <View accessibilityLabel="Saved" onTouchStart={hold} onTouchEnd={release} onTouchCancel={release} style={styles.lines}>
      {items.map((item, index) => (
        <Line key={item.transactionId} id={id} item={item} phase={phase} last={index === items.length - 1} held={held} chat={chat} locked={locked} />
      ))}
    </View>
  );
}

function Line({ id, item, phase, last, held, chat, locked }: { id: string; item: SaveReceipt; phase: LinePhase; last: boolean; held: boolean; chat: Chat; locked: boolean }) {
  const palette = usePalette();
  const { onScreen } = useLive();
  const undone = phase === 'undone';
  const settled = phase === 'saved' || undone;
  const title = item.budget && undone ? 'Undone' : item.item;
  const detail = item.budget ? '' : `${money(typedMinor(item.amount), item.currency)} · ${item.category}`;
  return (
    <Card style={[styles.line, !settled && styles.raised]}>
      <View style={[styles.mark, { backgroundColor: undone ? palette.muted : palette.income }, phase === 'saved' && styles.settledMark]}>
        <SymbolView name={undone ? 'xmark' : 'checkmark'} size={13} weight="bold" tintColor={palette.bg} />
      </View>
      <View accessible style={styles.what}>
        <Text numberOfLines={item.budget ? undefined : 1} style={[styles.item, { color: palette.ink }]}>
          {title}
        </Text>
        {detail ? <Text style={[styles.detail, { color: palette.muted }]}>{detail}</Text> : null}
      </View>
      {last && !settled ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Undo ${title}`}
          accessibilityState={{ disabled: locked, busy: phase === 'undoing' }}
          disabled={locked || phase === 'undoing'}
          hitSlop={8}
          onPress={() => void chat.undo(id)}
          style={({ pressed }) => [styles.undo, { backgroundColor: palette.accentSoft, opacity: locked || phase === 'undoing' ? 0.45 : pressed ? 0.7 : 1 }]}>
          <Text style={[styles.undoText, { color: palette.accent }]}>Undo</Text>
        </Pressable>
      ) : null}
      {last && settled && !(item.budget && undone) ? (
        <Animated.Text entering={FadeIn.duration(240)} style={[styles.state, { color: palette.muted }]}>
          {undone ? 'Undone' : 'Saved'}
        </Animated.Text>
      ) : null}
      {last && !settled ? <UndoBar running={phase === 'counting' && !held && onScreen} onEnd={() => chat.settleLine(id)} /> : null}
    </Card>
  );
}

/** The time left to undo. It's a clock, not decoration, so it runs with Reduce Motion on too; with VoiceOver on it waits. */
function UndoBar({ running, onEnd }: { running: boolean; onEnd: () => void }) {
  const palette = usePalette();
  const left = useSharedValue(1);
  useEffect(() => {
    if (!running || voiceOverOn()) return;
    left.set(withTiming(0, { duration: UNDO_MS * left.get(), easing: Easing.linear, reduceMotion: ReduceMotion.Never }, (finished) => {
      if (finished) scheduleOnRN(onEnd);
    }));
    return () => cancelAnimation(left);
  }, [running, left, onEnd]);
  const width = useAnimatedStyle(() => ({ transform: [{ scaleX: left.get() }] }));
  return <Animated.View accessible={false} style={[styles.bar, { backgroundColor: `${palette.accent}73` }, width]} />;
}

const styles = StyleSheet.create({
  lines: { maxWidth: '100%', gap: 6 },
  line: { minWidth: 240, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: 12, paddingRight: 10, borderRadius: 16 },
  raised: { boxShadow: '0 8px 24px -12px rgba(20, 14, 48, 0.22)' },
  mark: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  settledMark: { opacity: 0.55 },
  what: { flexShrink: 1, flexGrow: 1 },
  item: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  detail: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  undo: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999 },
  undoText: { fontSize: 14, fontWeight: '600' },
  state: { paddingHorizontal: 6, fontSize: 14 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, transformOrigin: 'left' },
});
