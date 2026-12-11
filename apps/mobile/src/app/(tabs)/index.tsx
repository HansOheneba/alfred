import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Composer, useDraft } from '@/components/chat/composer';
import { MessageRow } from '@/components/chat/message-row';
import { PromptRow } from '@/components/chat/prompts';
import { Thinking } from '@/components/chat/thinking';
import { Screen } from '@/components/money/screen';
import { promptFor, type Suggestion } from '@/lib/follow-ups';
import { rowsOf, type Row } from '@/lib/message-view';
import { threadKey } from '@/lib/thread';
import { useChat } from '@/lib/use-chat';
import { usePalette } from '@/lib/use-palette';

/** This close to the newest message counts as looking at it. */
const NEAR_END = 60;

/** Chat with Alfred: the home tab. What happens in it is decided in lib/chat-store.ts; this draws it. */
export default function ChatScreen() {
  const palette = usePalette();
  const list = useRef<FlatList<Row>>(null);
  const [atEnd, setAtEnd] = useState(true);
  const [pulled, setPulled] = useState(false);
  const [writing, setWriting] = useState(false);
  const draft = useDraft();
  const { chat, state } = useChat(atEnd);
  const { busy, fresh, readError, error } = state;
  const locked = busy || !fresh;
  const prompt = promptFor(state, !draft.text.trim());
  const rows = rowsOf(state).reverse();

  // Whatever was just sent, from wherever in the thread, shows at the end.
  useEffect(() => {
    if (busy) list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [busy]);

  // iOS doesn't follow the newest message while another tab is showing.
  const end = useRef(atEnd);
  useFocusEffect(
    useCallback(() => {
      if (end.current) list.current?.scrollToOffset({ offset: 0, animated: false });
    }, []),
  );

  const pick = (suggestion: Suggestion) => (suggestion.fill ? draft.fill(suggestion.text) : void chat.say(suggestion.text));
  const refresh = () => {
    setPulled(true);
    void chat.refresh().finally(() => setPulled(false));
  };
  const tryAgain = () => void chat.refresh();

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        {rows.length || fresh ? (
          <FlatList
            ref={list}
            inverted
            data={rows}
            keyExtractor={(row) => threadKey(row.message)}
            renderItem={({ item }) => (
              <View style={styles.row}>
                <MessageRow row={item} chat={chat} locked={locked} />
              </View>
            )}
            // Inverted, so this is the end of the thread.
            ListHeaderComponent={
              <View>
                {busy ? <View style={styles.row}><Thinking step={state.step} /></View> : null}
                {error ? (
                  <Text accessibilityRole="alert" style={[styles.error, { color: palette.danger, borderColor: palette.danger }]}>
                    {error}
                  </Text>
                ) : null}
                {state.choicesFailed ? <Problem text="The answer choices couldn't load. You can type your reply or try again." onRetry={tryAgain} /> : null}
                {!fresh && readError ? <Problem text={readError} onRetry={tryAgain} /> : null}
              </View>
            }
            contentContainerStyle={styles.thread}
            maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: NEAR_END }}
            onScroll={({ nativeEvent }) => {
              end.current = nativeEvent.contentOffset.y < NEAR_END;
              setAtEnd(end.current);
            }}
            scrollEventThrottle={100}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={pulled} onRefresh={refresh} tintColor={palette.accent} />}
            style={styles.fill}
          />
        ) : (
          <View style={styles.center}>{readError ? <Problem text={readError} onRetry={tryAgain} /> : <ActivityIndicator color={palette.accent} accessibilityLabel="Loading" />}</View>
        )}
        {/* With the keyboard up there's no room for things to ask next, so only what's being asked stays. */}
        {prompt && !(writing && prompt.kind === 'followUps') ? <PromptRow key={prompt.kind} prompt={prompt} chat={chat} onPick={pick} /> : null}
        <Composer draft={draft} locked={locked} onSend={(text) => void chat.say(text)} onPhoto={(uri) => void chat.sendPhoto(uri)} onFocus={setWriting} />
      </KeyboardAvoidingView>
    </Screen>
  );
}

function Problem({ text, onRetry }: { text: string; onRetry: () => void }) {
  const palette = usePalette();
  return (
    <View style={styles.problem}>
      <Text accessibilityRole="alert" style={[styles.problemText, { color: palette.muted }]}>
        {text}
      </Text>
      <Button compact kind="plain" title="Try again" onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', padding: 16 },
  // Upside down, so the top padding is the space under the newest message.
  thread: { paddingHorizontal: 16, paddingTop: 16 },
  row: { paddingTop: 16 },
  error: { marginTop: 16, padding: 12, borderWidth: 1, borderRadius: 12, fontSize: 15, lineHeight: 22 },
  problem: { alignItems: 'center', gap: 4, paddingTop: 16 },
  problemText: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
