import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Bubble, Words } from '@/components/chat/bubble';
import { Chip } from '@/components/chat/chips';
import type { Chat } from '@/lib/chat-store';
import { localDay, type MessageView } from '@/lib/message-view';
import type { ChatMessage } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';

export function Question({ text, view: { actionId, answers, choices }, chat, locked }: { text: string; view: Extract<MessageView, { kind: 'decision' }>; chat: Chat; locked: boolean }) {
  return (
    <>
      <Bubble said={text}>
        <Words text={text} />
      </Bubble>
      <View style={styles.answers}>
        <Chip filled label={answers.confirm} disabled={locked} onPress={() => void chat.decide('confirm', actionId)} />
        <Chip label={answers.cancel} disabled={locked} onPress={() => void chat.decide('cancel', actionId)} />
        {choices.map((item) => (
          <Chip key={item.choice} label={item.label} disabled={locked} onPress={() => void chat.choose(item.choice, item.label)} />
        ))}
      </View>
    </>
  );
}

export function BudgetOffered({ message: { id, text }, chat, locked }: { message: ChatMessage; chat: Chat; locked: boolean }) {
  const palette = usePalette();
  const [state, setState] = useState<'open' | 'busy' | 'failed'>('open');
  const answer = async (accept: boolean) => {
    setState('busy');
    setState((await chat.answerOffer(id, accept, localDay(Date.now()).slice(0, 7))) ? 'open' : 'failed');
  };
  const disabled = locked || state === 'busy';
  return (
    <>
      <Bubble said={text}>
        <Words text={text} />
      </Bubble>
      <View style={styles.answers}>
        <Chip filled label="Set it" disabled={disabled} onPress={() => void answer(true)} />
        <Chip label="Not now" disabled={disabled} onPress={() => void answer(false)} />
      </View>
      {state === 'failed' ? (
        <Text accessibilityRole="alert" style={[styles.failed, { color: palette.danger }]}>
          That couldn’t be saved. Try again.
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  failed: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
});
