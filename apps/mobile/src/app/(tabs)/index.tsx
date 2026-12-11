import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { MessageRow } from '@/components/chat/message-row';
import { CardAnswers, Choices, LiveStep } from '@/components/chat/turn-extras';
import { Spacing } from '@/constants/theme';
import { cardAnswers, loadHistory, mergeThread, newClientId, sendTurn, type ChatChoice, type ChatMessage, type TurnBody } from '@/lib/chat';
import { useMarkOverviewStale } from '@/lib/overview';
import { usePalette } from '@/lib/use-palette';

const MAX_CHARS = 2000;

/** Chat with Alfred: the home tab. Replies stream their steps in while Alfred works. */
export default function ChatScreen() {
  const palette = usePalette();
  const markOverviewStale = useMarkOverviewStale();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [choices, setChoices] = useState<ChatChoice[][]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState('');
  const sending = useRef(false);
  // The box holds its own text and React only reads it: writing it back on every keystroke drops fast typing.
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  /** Shows the conversation once it's read; state changes only when the read settles. */
  const load = useCallback(
    () =>
      loadHistory()
        .then((history) => {
          setMessages(history.messages);
          setChoices(history.choices);
          setLoadError('');
        })
        .catch((problem: unknown) => setLoadError(problem instanceof Error ? problem.message : 'Alfred could not load your conversation.'))
        .finally(() => {
          setLoading(false);
          setRefreshing(false);
        }),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function send(body: TurnBody, shown?: { text: string }) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    setStep(null);
    const shownChoices = choices;
    setChoices([]);
    if (shown) {
      const pending: ChatMessage = { id: body.clientId, role: 'user', text: shown.text, channel: 'web', createdAt: new Date().toISOString(), clientId: body.clientId, status: 'sending' };
      setMessages((current) => mergeThread(current, [pending]));
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const turn = await sendTurn(body, setStep);
      if (turn.ledgerChanged) markOverviewStale();
      const answered = 'actionId' in body ? body.actionId : turn.settledActionId;
      setMessages((current) =>
        mergeThread(
          current.map((message) => (answered && message.actionId === answered ? { ...message, settled: true } : message)),
          turn.messages,
        ),
      );
      setChoices(turn.choices);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (problem) {
      if (shown) setMessages((current) => current.map((message) => (message.clientId === body.clientId && message.role === 'user' ? { ...message, status: 'failed' } : message)));
      setChoices(shownChoices);
      setError(problem instanceof Error && problem.message !== 'Network request failed' ? problem.message : 'Alfred could not reach the server.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      sending.current = false;
      setBusy(false);
      setStep(null);
    }
  }

  function submit() {
    const said = text.trim();
    if (!said || busy) return;
    setText('');
    input.current?.clear();
    void send({ text: said, clientId: newClientId() }, { text: said });
  }

  const retry = (message: ChatMessage) => void send({ text: message.text, clientId: message.clientId ?? newClientId() }, { text: message.text });

  // The newest card still waiting for an answer. An older one Alfred moved past reads "Not saved".
  const lastCard = useMemo(() => [...messages].reverse().find((message) => message.role === 'assistant' && message.actionId), [messages]);
  const liveCard = lastCard && !lastCard.settled && !lastCard.cardExpired ? lastCard : undefined;
  const reversed = useMemo(() => [...messages].reverse(), [messages]);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: palette.bg }]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.screen, { backgroundColor: palette.bg }]}>
      <View style={[styles.header, { borderBottomColor: palette.line }]}>
        <Image source={require('@/assets/images/icon.png')} style={styles.avatar} accessibilityIgnoresInvertColors />
        <Text style={[styles.title, { color: palette.ink }]}>Alfred</Text>
      </View>
      <KeyboardAvoidingView behavior="padding" style={styles.screen} keyboardVerticalOffset={0}>
        {loadError ? (
          <View style={styles.center}>
            <Text style={[styles.empty, { color: palette.muted }]}>{loadError}</Text>
            <Button title="Try again" kind="plain" onPress={() => { setLoading(true); void load(); }} />
          </View>
        ) : (
          <FlatList
            inverted
            data={reversed}
            keyExtractor={(message) => message.id}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
            renderItem={({ item }) => (
              <MessageRow message={item} onRetry={retry} notSaved={Boolean(item.cardExpired || (item.actionId && item.id !== liveCard?.id)) && !item.settled} />
            )}
            ListHeaderComponent={
              <View>
                {busy ? <LiveStep step={step} /> : null}
                {!busy && liveCard?.actionId ? (
                  <CardAnswers
                    labels={cardAnswers(liveCard.text)}
                    disabled={busy}
                    onAnswer={(decision) => void send({ decision, actionId: liveCard.actionId!, clientId: `${decision}-${liveCard.actionId}` })}
                  />
                ) : null}
                {!busy ? <Choices choices={choices} disabled={busy} onChoose={(choice, label) => void send({ choice, clientId: newClientId() }, { text: label })} /> : null}
                {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
              </View>
            }
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Text style={[styles.empty, { color: palette.muted }]}>Tell Alfred about a payment, or ask how your month is going.</Text>
              </View>
            }
          />
        )}
        <View style={[styles.composer, { borderTopColor: palette.line, backgroundColor: palette.bg }]}>
          <TextInput
            style={[styles.input, { backgroundColor: palette.surface2, color: palette.ink }]}
            ref={input}
            onChangeText={setText}
            placeholder="Tell Alfred about a payment…"
            placeholderTextColor={palette.muted}
            multiline
            maxLength={MAX_CHARS}
            accessibilityLabel="Message Alfred"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={!text.trim() || busy}
            onPress={submit}
            hitSlop={8}
            style={({ pressed }) => ({ opacity: !text.trim() || busy ? 0.35 : pressed ? 0.6 : 1 })}>
            <SymbolView name="arrow.up.circle.fill" size={34} tintColor={palette.accent} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four, gap: Spacing.three },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingBottom: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  avatar: { width: 32, height: 32, borderRadius: 16 },
  title: { fontSize: 20, fontWeight: '700' },
  list: { paddingVertical: Spacing.two, flexGrow: 1 },
  emptyWrap: { flex: 1, justifyContent: 'center', padding: Spacing.four, transform: [{ scaleY: -1 }] },
  empty: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  error: { color: '#d92d20', fontSize: 15, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 40, maxHeight: 140, borderRadius: 20, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, fontSize: 17 },
});
