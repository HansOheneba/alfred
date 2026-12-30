import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { AlwaysRow, Disc, type PaymentTarget } from '@/components/chat/payment-card';
import { BottomSheet, type SheetHandle } from '@/components/money/sheet';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import type { Chat, ChatState } from '@/lib/chat-store';
import { BETWEEN_ACCOUNTS, choiceLook, currentChoice, paymentCard, reasonChoices, type PaymentCard } from '@/lib/payment-card';
import { usePalette } from '@/lib/use-palette';

/** Every answer to "What was it for?" */
export function ReasonSheet({ sheet, chat, state }: { sheet: SheetHandle<PaymentTarget>; chat: Chat; state: ChatState }) {
  const palette = usePalette();
  const [removing, setRemoving] = useState<'ask' | 'busy' | 'failed' | null>(null);
  const target = sheet.item;
  const cardOf = (id: string): PaymentCard | null => {
    const message = state.messages.find((item) => item.id === id);
    return message ? paymentCard(message, state.filing[id]?.choice) : null;
  };
  const card = target ? cardOf(target.id) : null;
  const trouble = card && state.trouble[card.id]?.text;

  const { close } = sheet;
  // What's shown stays put while the sheet fades away.
  const dismissed = () => {
    setRemoving(null);
    sheet.dismissed();
  };
  const pick = (choice: string) => {
    if (!card || !target) return;
    void chat.file(card.id, choice);
    if (target.mode === 'answer') close();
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
      title="What was it for?"
      onClose={close}
      onDismissed={dismissed}
      trailing={target?.mode === 'answer' ? { title: 'Cancel', onPress: close } : undefined}>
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
      ) : null}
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
  choice: { flexGrow: 1, flexBasis: '45%', minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 8, paddingRight: 10, borderRadius: Corners.pill },
  wide: { flexBasis: '100%' },
  choiceName: { flex: 1, fontSize: 16, lineHeight: 22 },
  chosen: { fontWeight: '600' },
  name: { fontSize: 17, lineHeight: 22 },
  end: { gap: 14, paddingTop: 6 },
  line: { height: StyleSheet.hairlineWidth },
  remove: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, borderRadius: Corners.pill },
  confirm: { gap: 8, paddingTop: 8 },
});
