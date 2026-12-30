import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/chat/chips';
import { Disc } from '@/components/chat/payment-card';
import { Card, RowLine } from '@/components/money/parts';
import { categoryLook } from '@/lib/category-look';
import type { Chat } from '@/lib/chat-store';
import type { LogItem, SaveCard } from '@/lib/log-card';
import { localDay, type MessageView } from '@/lib/message-view';
import { dayName } from '@/lib/money';
import { usePalette } from '@/lib/use-palette';

const today = () => localDay(Date.now());

type Props = { card: SaveCard; view: Extract<MessageView, { kind: 'decision' | 'text' }>; chat: Chat; locked: boolean };

/** Payments Alfred understood from a message, before they're saved. */
export function SaveCardView({ card: { question, items }, view, chat, locked }: Props) {
  const palette = usePalette();
  const notSaved = view.kind === 'text' && view.note === 'notSaved';
  return (
    <Card style={styles.card}>
      {items.map((item, index) => (
        <View key={index}>
          {index ? <RowLine inset={70} /> : null}
          <Item item={item} faded={notSaved} status={notSaved && !index ? 'Not saved' : null} />
        </View>
      ))}
      {view.kind === 'decision' ? (
        <View style={[styles.ask, { backgroundColor: palette.surface2 }]}>
          {question ? <Text style={[styles.question, { color: palette.ink }]}>{question}</Text> : null}
          {view.choices.length ? (
            <View style={styles.choices}>
              {view.choices.map((item) => (
                <Chip key={item.choice} label={item.label} disabled={locked} onPress={() => void chat.choose(item.choice, item.label)} />
              ))}
            </View>
          ) : null}
          <Answer many={items.length > 1} actionId={view.actionId} chat={chat} locked={locked} />
        </View>
      ) : null}
    </Card>
  );
}

function Item({ item: { kind, amount, paid, category, description, date }, faded, status }: { item: LogItem; faded: boolean; status: string | null }) {
  const palette = usePalette();
  const name = description ?? category;
  const detail = [description ? category : null, dayName(date, today()), paid && `Paid ${paid}`].filter(Boolean).join(' · ');
  return (
    <View accessible accessibilityLabel={[name, kind === 'in' ? `${amount} in` : amount, detail, status].filter(Boolean).join(', ')} style={styles.item}>
      <Disc look={categoryLook(category, kind === 'in' ? 'income' : 'expense')} size={44} faded={faded} />
      <View style={styles.lines}>
        <View style={styles.line}>
          <Text numberOfLines={2} style={[styles.name, styles.stretch, { color: faded ? palette.muted : palette.ink }]}>
            {name}
          </Text>
          <Text style={[styles.name, styles.figure, { color: faded ? palette.muted : kind === 'in' ? palette.income : palette.ink }]}>{amount}</Text>
        </View>
        <View style={styles.line}>
          <Text style={[styles.small, styles.stretch, { color: palette.muted }]}>{detail}</Text>
          {status ? <Text style={[styles.small, styles.medium, { color: palette.muted }]}>{status}</Text> : null}
        </View>
      </View>
    </View>
  );
}

function Answer({ many, actionId, chat, locked }: { many: boolean; actionId: string; chat: Chat; locked: boolean }) {
  const palette = usePalette();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    await chat.decide('confirm', actionId);
    setSaving(false);
  };
  const faded = (pressed: boolean) => (locked && !saving ? 0.45 : pressed ? 0.7 : 1);
  return (
    <View style={styles.answers}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: locked }}
        disabled={locked}
        hitSlop={2}
        onPress={() => void chat.decide('cancel', actionId)}
        style={({ pressed }) => [styles.answer, { backgroundColor: palette.surface, opacity: faded(pressed) }]}>
        <Text style={[styles.answerText, { color: palette.ink }]}>Cancel</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: locked, busy: saving }}
        disabled={locked}
        hitSlop={2}
        onPress={() => void save()}
        style={({ pressed }) => [styles.answer, styles.stretch, { backgroundColor: palette.accent, opacity: faded(pressed) }]}>
        {saving ? <ActivityIndicator color={palette.accentInk} /> : <Text style={[styles.answerText, { color: palette.accentInk }]}>{many ? 'Save all' : 'Save'}</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { alignSelf: 'stretch' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 14, paddingRight: 16 },
  lines: { flex: 1, gap: 1 },
  line: { flexDirection: 'row', gap: 12 },
  stretch: { flex: 1 },
  name: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  figure: { fontVariant: ['tabular-nums'] },
  small: { fontSize: 13, lineHeight: 18 },
  medium: { fontWeight: '500' },
  ask: { gap: 12, padding: 12 },
  question: { paddingHorizontal: 2, fontSize: 14, lineHeight: 20 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  answers: { flexDirection: 'row', gap: 8 },
  answer: { minHeight: 40, borderRadius: 20, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  answerText: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
});
