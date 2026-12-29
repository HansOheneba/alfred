import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/button';
import { AlwaysRow, Disc, lookOf, type PaymentTarget } from '@/components/chat/payment-card';
import { BottomSheet, type SheetHandle } from '@/components/money/sheet';
import { SymbolView } from '@/components/symbol';
import type { Chat, ChatState } from '@/lib/chat-store';
import { BETWEEN_ACCOUNTS, choiceLook, currentChoice, paymentCard, reasonChoices, type PaymentCard } from '@/lib/payment-card';
import { usePalette } from '@/lib/use-palette';

/** Every answer to "What was it for?", for one payment or for each one waiting. */
export function ReasonSheet({ sheet, chat, state }: { sheet: SheetHandle<PaymentTarget>; chat: Chat; state: ChatState }) {
  const palette = usePalette();
  const [removing, setRemoving] = useState<'ask' | 'busy' | 'failed' | null>(null);
  const target = sheet.item;
  const cardOf = (id: string): PaymentCard | null => {
    const message = state.messages.find((item) => item.id === id);
    return message ? paymentCard(message, state.filing[id]?.choice) : null;
  };
  const card = target?.id ? cardOf(target.id) : null;
  const trouble = card && state.trouble[card.id]?.text;
  const waiting = target?.mode === 'all' ? target.ids.flatMap((id) => cardOf(id) ?? []).filter((item) => item.asks) : [];

  const { close } = sheet;
  // What's shown stays put while the sheet fades away.
  const dismissed = () => {
    setRemoving(null);
    sheet.dismissed();
  };
  const back = () => (target?.mode === 'all' ? sheet.update({ ...target, id: null }) : close());
  const pick = (choice: string) => {
    if (!card || !target) return;
    void chat.file(card.id, choice);
    if (target.mode === 'answer' || (target.mode === 'all' && waiting.every((item) => item.id === card.id))) close();
    else if (target.mode === 'all') back();
  };
  const remove = async () => {
    if (!card) return;
    setRemoving('busy');
    if (await chat.remove(card.id)) close();
    else setRemoving('failed');
  };

  if (removing && card) {
    return (
      <BottomSheet open={sheet.open} title={`Remove ${card.name}?`} onClose={close} onDismissed={dismissed} trailing={null}>
        <Confirm failed={removing === 'failed'} busy={removing === 'busy'} onRemove={() => void remove()} onCancel={() => setRemoving(null)} />
      </BottomSheet>
    );
  }
  return (
    <BottomSheet
      open={sheet.open}
      title={card ? 'What was it for?' : 'What were these for?'}
      onClose={close}
      onDismissed={dismissed}
      trailing={card && target?.mode !== 'change' ? { title: 'Cancel', onPress: back } : undefined}>
      {card ? (
        <>
          <About words={card.about} />
          {trouble ? (
            <Text accessibilityRole="alert" style={[styles.trouble, { color: palette.danger }]}>
              {trouble}
            </Text>
          ) : null}
          <Choices card={card} onPick={pick} />
          {target?.mode === 'change' && (card.always || card.transactionId) ? (
            <View style={styles.end}>
              <View style={[styles.line, { backgroundColor: palette.sheetLine }]} />
              {card.always ? <AlwaysRow always={card.always} onChange={(on) => void chat.setAlways(card.id, on)} /> : null}
              {card.transactionId ? <Remove onPress={() => setRemoving('ask')} /> : null}
            </View>
          ) : null}
        </>
      ) : (
        <Waiting cards={waiting} onOpen={(id) => target?.mode === 'all' && sheet.update({ ...target, id })} />
      )}
    </BottomSheet>
  );
}

function About({ words }: { words: string }) {
  const palette = usePalette();
  return <Text style={[styles.about, { color: palette.muted }]}>{words}</Text>;
}

function Choices({ card, onPick }: { card: PaymentCard; onPick: (choice: string) => void }) {
  const palette = usePalette();
  const current = currentChoice(card);
  return (
    <View style={styles.choices}>
      {[...reasonChoices(card.direction).filter((choice) => choice !== BETWEEN_ACCOUNTS), BETWEEN_ACCOUNTS].map((choice) => {
        const on = choice === current;
        const look = choiceLook(choice);
        return (
          <Pressable
            key={choice}
            accessibilityRole="button"
            accessibilityLabel={choice}
            accessibilityState={{ selected: on }}
            disabled={on}
            onPress={() => onPick(choice)}
            style={({ pressed }) => [styles.choice, choice === BETWEEN_ACCOUNTS && styles.wide, on && { backgroundColor: palette.accentSoft }, pressed && { backgroundColor: palette.surface2 }]}>
            {look ? <Disc look={look} size={40} /> : null}
            <Text style={[styles.choiceName, on && styles.chosen, { color: palette.ink }]}>{choice}</Text>
            {on ? <SymbolView name="checkmark" size={16} weight="semibold" tintColor={palette.accent} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function Waiting({ cards, onOpen }: { cards: PaymentCard[]; onOpen: (id: string) => void }) {
  const palette = usePalette();
  const { height } = useWindowDimensions();
  return (
    <ScrollView alwaysBounceVertical={false} style={{ flexGrow: 0, maxHeight: height * 0.6 }}>
      {cards.map((card, index) => (
        <Pressable
          key={card.id}
          accessibilityRole="button"
          accessibilityLabel={`${card.name}, ${card.amount}, ${card.detail}`}
          onPress={() => onOpen(card.id)}
          style={({ pressed }) => [styles.waiting, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.sheetLine }, pressed && { opacity: 0.6 }]}>
          <Disc look={lookOf(card)} size={40} />
          <View style={styles.what}>
            <Text numberOfLines={1} style={[styles.name, { color: palette.ink }]}>
              {card.name}
            </Text>
            <Text numberOfLines={1} style={[styles.detail, { color: palette.muted }]}>
              {card.detail}
            </Text>
          </View>
          <Text style={[styles.amount, { color: card.kind === 'in' ? palette.income : palette.ink }]}>{card.amount}</Text>
          <SymbolView name="chevron.right" size={12} weight="medium" tintColor={palette.muted} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

function Remove({ onPress }: { onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.remove, { backgroundColor: palette.surface2, opacity: pressed ? 0.6 : 1 }]}>
      <SymbolView name="trash" size={18} tintColor={palette.ink} />
      <Text style={[styles.name, { color: palette.ink }]}>Remove payment</Text>
    </Pressable>
  );
}

function Confirm({ failed, busy, onRemove, onCancel }: { failed: boolean; busy: boolean; onRemove: () => void; onCancel: () => void }) {
  const palette = usePalette();
  return (
    <>
      <Text style={[styles.about, { color: palette.muted }]}>This removes it from your records and totals.</Text>
      {failed ? (
        <Text accessibilityRole="alert" style={[styles.about, { color: palette.danger }]}>
          That payment couldn’t be removed. Try again.
        </Text>
      ) : null}
      <View style={styles.confirm}>
        <Button title="Remove payment" kind="danger" busy={busy} onPress={onRemove} />
        <Button title="Cancel" kind="secondary" disabled={busy} onPress={onCancel} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  about: { marginTop: -8, fontSize: 15, lineHeight: 20 },
  trouble: { fontSize: 15, lineHeight: 20 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6, rowGap: 2, marginHorizontal: -8 },
  choice: { flexGrow: 1, flexBasis: '45%', minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 8, paddingRight: 10, borderRadius: 12 },
  wide: { flexBasis: '100%' },
  choiceName: { flex: 1, fontSize: 16, lineHeight: 22 },
  chosen: { fontWeight: '600' },
  waiting: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 12 },
  what: { flex: 1 },
  name: { fontSize: 17, lineHeight: 22 },
  detail: { fontSize: 14, lineHeight: 19 },
  amount: { fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
  end: { gap: 14, paddingTop: 6 },
  line: { height: StyleSheet.hairlineWidth },
  remove: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, borderRadius: 16 },
  confirm: { gap: 8, paddingTop: 8 },
});
