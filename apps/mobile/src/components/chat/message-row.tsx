import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AlfredRow, ArrivingWords, Bubble, TelegramLabel, Words } from '@/components/chat/bubble';
import { ReplyChart } from '@/components/chat/charts';
import { Answers } from '@/components/chat/chips';
import { AnnouncementCard, WeeklyCard } from '@/components/chat/letter-cards';
import { MilestoneCard } from '@/components/chat/milestone-card';
import { MonthCardView } from '@/components/chat/month-card';
import { PaymentRow, type PaymentTarget } from '@/components/chat/payment-card';
import { Receipts } from '@/components/chat/receipts';
import { BudgetOffered, Question } from '@/components/chat/question';
import { SaveCardView } from '@/components/chat/save-card';
import { Corners } from '@/constants/theme';
import type { Chat } from '@/lib/chat-store';
import type { MessageView, Row } from '@/lib/message-view';
import { isPhoto, PHOTO_TEXT, type ChatMessage } from '@/lib/thread';
import { keptPhoto } from '@/lib/thread-cache';
import { usePalette } from '@/lib/use-palette';

type Props = { message: ChatMessage; chat: Chat; /** Nothing can be sent right now: Alfred is busy, or the thread is last visit's copy. */ locked: boolean };

export function MessageRow({ row: { message, view }, chat, locked, onOpen }: { row: Row; onOpen: (target: PaymentTarget) => void } & Omit<Props, 'message'>) {
  if (view.kind === 'user') return <Mine message={message} canRetry={view.canRetry} chat={chat} locked={locked} />;
  if (view.kind === 'payment') return <PaymentRow view={view} chat={chat} locked={locked} onOpen={onOpen} />;
  if (view.kind === 'milestone') return <MilestoneCard note={view.note} justArrived={view.justArrived} />;
  if (view.kind === 'month') return <MonthCardView card={view.card} disabled={locked} onAsk={(text) => void chat.say(text)} />;
  if ((view.kind === 'decision' || view.kind === 'text') && view.card) {
    return (
      <View style={styles.save}>
        {message.channel === 'telegram' ? <TelegramLabel /> : null}
        <SaveCardView card={view.card} view={view} chat={chat} locked={locked} />
        <WithIt message={message} extras={view.extras} chat={chat} locked={locked} />
      </View>
    );
  }
  return (
    <AlfredRow telegram={message.channel === 'telegram'}>
      <Said message={message} view={view} chat={chat} locked={locked} />
      {'extras' in view ? <WithIt message={message} extras={view.extras} chat={chat} locked={locked} /> : null}
    </AlfredRow>
  );
}

type Spoken = Exclude<MessageView, { kind: 'user' | 'milestone' | 'month' | 'payment' }>;

function Said({ message, view, chat, locked }: Props & { view: Spoken }) {
  const palette = usePalette();
  switch (view.kind) {
    case 'arriving':
      return (
        <Bubble said={message.text}>
          <ArrivingWords message={message} chat={chat} />
        </Bubble>
      );
    case 'teamAnnouncement':
      return <AnnouncementCard message={message} note={view.note} chat={chat} locked={locked} />;
    case 'decision':
      return <Question text={message.text} view={view} chat={chat} locked={locked} />;
    case 'budgetOffer':
      return <BudgetOffered message={message} chat={chat} locked={locked} />;
    case 'receiptOnly':
      return null;
    case 'text': {
      const note = view.note && { notSaved: { words: 'Not saved', color: palette.muted }, budgetSet: { words: 'Budget set', color: palette.income } }[view.note];
      return (
        <Bubble said={note ? `${message.text} ${note.words}` : message.text}>
          <Words text={message.text} />
          {note ? <Text style={[styles.note, { color: note.color }]}>{note.words}</Text> : null}
        </Bubble>
      );
    }
  }
}

function WithIt({ message, extras: { receipts, weekly, chart, choices }, chat, locked }: Props & { extras: Extract<Spoken, { extras: object }>['extras'] }) {
  return (
    <>
      {receipts ? <Receipts id={message.id} items={receipts.items} phase={receipts.phase} chat={chat} locked={locked} /> : null}
      {weekly ? <WeeklyCard card={weekly} /> : null}
      {chart ? <ReplyChart chart={chart} onAsk={locked ? null : (text) => void chat.say(text)} /> : null}
      {choices ? <Answers choices={choices} chat={chat} locked={locked} /> : null}
    </>
  );
}

function MyWords({ text, sending }: { text: string; sending: boolean }) {
  const palette = usePalette();
  return (
    <View accessible accessibilityLabel={`You: ${text}`} style={[styles.bubble, { backgroundColor: palette.accent }, sending && styles.sending]}>
      <Text selectable style={[styles.text, { color: palette.accentInk }]}>
        {text}
      </Text>
    </View>
  );
}

/** The photo itself, or the label on a phone that doesn't have it. */
function Photo({ message: { clientId, photo, status } }: { message: ChatMessage }) {
  const palette = usePalette();
  const [ratio, setRatio] = useState(3 / 4);
  const [missing, setMissing] = useState<string | null>(null);
  const sending = status === 'sending';
  const uri = (clientId && keptPhoto(clientId)) || photo;
  if (!uri || missing === uri) return <MyWords text={PHOTO_TEXT} sending={sending} />;
  return (
    <Image
      source={{ uri }}
      accessible
      accessibilityLabel="Photo you sent"
      contentFit="cover"
      onLoad={({ source }) => setRatio(source.width / source.height)}
      onError={() => setMissing(uri)}
      style={[styles.photo, { width: Math.min(PHOTO.width, PHOTO.height * ratio), aspectRatio: ratio, backgroundColor: palette.surface, borderColor: palette.line }, sending && styles.sending]}
    />
  );
}

function Mine({ message, canRetry, chat, locked }: Props & { canRetry: boolean }) {
  const palette = usePalette();
  return (
    <View style={styles.mine}>
      {message.channel === 'telegram' ? <TelegramLabel /> : null}
      {isPhoto(message.text) ? <Photo message={message} /> : <MyWords text={message.text} sending={message.status === 'sending'} />}
      {canRetry ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Not sent. Retry" disabled={locked} hitSlop={{ top: 4, bottom: 12, left: 16, right: 16 }} onPress={() => void chat.retry(message)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
          <Text style={[styles.retry, { color: palette.danger }]}>Not sent · Retry</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The most room a photo takes, as on the web. */
const PHOTO = { width: 240, height: 320 };

const styles = StyleSheet.create({
  save: { alignItems: 'flex-start', gap: 12 },
  note: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  mine: { alignItems: 'flex-end', gap: 8 },
  bubble: { maxWidth: 280, paddingHorizontal: 15, paddingVertical: 11, borderRadius: Corners.card, borderCurve: 'continuous', borderBottomRightRadius: Corners.tail },
  photo: { borderWidth: StyleSheet.hairlineWidth, borderRadius: Corners.card, borderCurve: 'continuous', borderBottomRightRadius: Corners.tail },
  sending: { opacity: 0.65 },
  text: { fontSize: 16, lineHeight: 22 },
  retry: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
});
