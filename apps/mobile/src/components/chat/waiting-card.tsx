import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chat/chips';
import { Words } from '@/components/chat/bubble';
import { CategoryTile } from '@/components/money/parts';
import { categoryLook } from '@/lib/category-look';
import type { Chat } from '@/lib/chat-store';
import type { LogCard } from '@/lib/log-card';
import type { MessageView } from '@/lib/message-view';
import { dayName } from '@/lib/money';
import type { ChatMessage } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';

type Answer = { title: string; onPress: () => void };

/** The day on this phone, YYYY-MM-DD. */
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Something Alfred needs a yes or no to, with its two answers inside it. */
function WaitingCard({ yes, no, disabled, children, more }: { yes: Answer; no: Answer; disabled: boolean; children: ReactNode; more?: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={[styles.card, { backgroundColor: palette.accentSoft, borderColor: palette.accentLine }]}>
      {children}
      <View style={styles.answers}>
        <View style={styles.answer}>
          <Button compact title={yes.title} onPress={yes.onPress} disabled={disabled} />
        </View>
        <View style={styles.answer}>
          <Button compact kind="secondary" title={no.title} onPress={no.onPress} disabled={disabled} />
        </View>
      </View>
      {more}
    </View>
  );
}

/** A card Alfred asks about before saving: one payment drawn out, or any other question in its own words. */
export function DecisionCard({ text, view, chat, locked }: { text: string; view: Extract<MessageView, { kind: 'decision' }>; chat: Chat; locked: boolean }) {
  return (
    <WaitingCard
      disabled={locked}
      yes={{ title: view.answers.confirm, onPress: () => void chat.decide('confirm', view.actionId) }}
      no={{ title: view.answers.cancel, onPress: () => void chat.decide('cancel', view.actionId) }}
      more={
        view.choices.length ? (
          <View style={styles.chips}>
            {view.choices.map((item) => (
              <Chip key={item.choice} label={item.label} disabled={locked} onPress={() => void chat.choose(item.choice, item.label)} />
            ))}
          </View>
        ) : null
      }>
      {view.card ? <Payment card={view.card} /> : <Words text={text} />}
    </WaitingCard>
  );
}

function Payment({ card }: { card: LogCard }) {
  const palette = usePalette();
  return (
    <View accessible style={styles.payment}>
      <Text style={[styles.question, { color: palette.ink }]}>{card.question}</Text>
      <CategoryTile round size={44} look={categoryLook(card.category, card.kind === 'in' ? 'income' : 'expense')} />
      <Text style={[styles.amount, { color: palette.ink }]}>{card.amount}</Text>
      <Text style={[styles.what, { color: palette.ink }]}>{card.description ? `${card.description} · ${card.category}` : card.category}</Text>
      <Text style={[styles.day, { color: palette.muted }]}>{dayName(card.date, today())}</Text>
    </View>
  );
}

/** Alfred's budget suggestion: Set it saves that budget in one tap; Not now puts the offer away. */
export function BudgetOfferCard({ message, chat, locked }: { message: ChatMessage; chat: Chat; locked: boolean }) {
  const palette = usePalette();
  const [state, setState] = useState<'open' | 'busy' | 'failed'>('open');
  const answer = (accept: boolean) => async () => {
    setState('busy');
    setState((await chat.answerOffer(message.id, accept, today().slice(0, 7))) ? 'open' : 'failed');
  };
  return (
    <WaitingCard
      disabled={locked || state === 'busy'}
      yes={{ title: 'Set it', onPress: answer(true) }}
      no={{ title: 'Not now', onPress: answer(false) }}
      more={
        state === 'failed' ? (
          <Text accessibilityRole="alert" style={[styles.failed, { color: palette.muted }]}>
            That couldn’t be saved. Try again.
          </Text>
        ) : null
      }>
      <Words text={message.text} />
    </WaitingCard>
  );
}

const styles = StyleSheet.create({
  card: { alignSelf: 'stretch', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderWidth: 1, borderRadius: 14 },
  answers: { flexDirection: 'row', gap: 8 },
  answer: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  payment: { alignItems: 'center' },
  question: { alignSelf: 'stretch', marginBottom: 12, fontSize: 16, lineHeight: 22, textAlign: 'center' },
  amount: { marginTop: 8, fontSize: 24, lineHeight: 32, fontWeight: '600', letterSpacing: -0.3, fontVariant: ['tabular-nums'], textAlign: 'center' },
  what: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  day: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  failed: { fontSize: 13, fontWeight: '600' },
});
