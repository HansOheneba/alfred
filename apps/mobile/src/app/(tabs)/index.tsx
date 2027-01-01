import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, Dimensions, FlatList, Keyboard, LayoutAnimation, RefreshControl, ScrollView, StyleSheet, Text, View, type ListViewToken, type ScrollViewProps } from 'react-native';

import { ShortcutsFix } from '@/components/automation/fix';
import { AutomationSetup } from '@/components/automation/setup';
import { useLoggingState, useLoggingTrouble } from '@/components/automation/trouble';
import { Button } from '@/components/button';
import { Composer, useDraft } from '@/components/chat/composer';
import { LoggingRow, type FixPage } from '@/components/chat/logging-row';
import { MessageRow } from '@/components/chat/message-row';
import type { PaymentTarget } from '@/components/chat/payment-card';
import { PromptRow } from '@/components/chat/prompts';
import { ReasonSheet } from '@/components/chat/reason-sheet';
import { Thinking } from '@/components/chat/thinking';
import { Screen } from '@/components/money/screen';
import { useSheet } from '@/components/money/sheet';
import { usePageSpace } from '@/components/page';
import { Corners } from '@/constants/theme';
import { promptFor, type Suggestion } from '@/lib/follow-ups';
import { useLive } from '@/lib/live';
import { threadRows, type SaidRow, type ThreadRow } from '@/lib/logging-trouble';
import { rowsOf } from '@/lib/message-view';
import { threadKey } from '@/lib/thread';
import { STALE_MS, useChat } from '@/lib/use-chat';
import { usePalette } from '@/lib/use-palette';

/** This close to the newest message counts as looking at it. */
const NEAR_END = 60;
const GAP = 14;
/** Extra room above and below a payment card, so a run of them doesn't read as one block. */
const CARD_ROOM = 5;

const HOLD_FIRST = { minIndexForVisible: 0 };
/** FlatList can only hold a message still, which leaves the newest one under the keyboard. At the end of the thread this holds the list's header instead. */
const renderThreadHoldingEnd = (props: ScrollViewProps) => <ScrollView {...props} maintainVisibleContentPosition={props.maintainVisibleContentPosition ?? HOLD_FIRST} />;

/** How much of the screen the keyboard covers. The change glides with the keyboard. */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const moves = Keyboard.addListener('keyboardWillChangeFrame', ({ duration, endCoordinates: { height: tall, screenY } }) => {
      // With cross-fade transitions on, iOS reports a hidden keyboard at the top of the screen.
      const next = tall && screenY ? Math.max(0, Dimensions.get('window').height - screenY) : 0;
      if (duration) LayoutAnimation.configureNext({ duration, update: { type: LayoutAnimation.Types.keyboard } });
      setHeight(next);
    });
    return () => moves.remove();
  }, []);
  return height;
}

const HALF_SEEN = { itemVisiblePercentThreshold: 50 };

/** What Alfred says about payment texts he can't log, and the pages that fix it. */
function useLoggingRow() {
  const trouble = useLoggingTrouble();
  const { said, unseen } = useLoggingState();
  const { onScreen } = useLive();
  const focused = useIsFocused();
  const [page, setPage] = useState<FixPage | null>(null);
  const [inView, setInView] = useState<number | null>(null);

  useEffect(() => {
    if (focused) void trouble.checkIfOlderThan(STALE_MS);
  }, [focused, trouble]);
  const seeing = focused && onScreen && unseen && inView === said?.at;
  useEffect(() => {
    if (seeing) trouble.seen();
  }, [seeing, trouble]);

  // The list keeps the first one it's given.
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const row: SaidRow | undefined = viewableItems.find(({ item }) => 'said' in item)?.item;
    setInView(row ? row.at : null);
  }, []);
  const open = (next: FixPage) => {
    Keyboard.dismiss();
    setPage(next);
  };
  const close = () => setPage(null);
  const pages = (
    <>
      <ShortcutsFix open={page === 'shortcuts'} onClose={close} />
      <AutomationSetup
        open={page === 'again'}
        again
        onClose={() => {
          close();
          void trouble.check();
        }}
      />
    </>
  );
  return { said, open, pages, onViewableItemsChanged };
}

export default function ChatScreen() {
  const palette = usePalette();
  const space = usePageSpace();
  const list = useRef<FlatList<ThreadRow>>(null);
  const [atEnd, setAtEnd] = useState(true);
  const [pulled, setPulled] = useState(false);
  const [dock, setDock] = useState(56);
  const keyboard = useKeyboardHeight();
  const sheet = useSheet<PaymentTarget>();
  const draft = useDraft();
  const { chat, state } = useChat(atEnd);
  const { busy, fresh, readError, error } = state;
  const locked = busy || !fresh;
  const prompt = promptFor(state, !draft.text.trim());
  const logging = useLoggingRow();
  const messages = rowsOf(state);
  const rows = threadRows(messages, logging.said, state.now).reverse();

  // Another page can put words in the box. Only the person sends them.
  const { question } = useLocalSearchParams<{ question?: string }>();
  const { fill } = draft;
  const asked = useEffectEvent((words: string) => {
    fill(words);
    router.setParams({ question: undefined });
  });
  useEffect(() => {
    if (question) asked(question);
  }, [question]);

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

  const below = keyboard ? keyboard + 12 : space.aboveNav;
  const under = below + dock + GAP;

  return (
    <Screen>
      {messages.length || fresh ? (
        <FlatList
          ref={list}
          inverted
          data={rows}
          keyExtractor={(row) => ('said' in row ? `logging:${row.at}` : threadKey(row.message))}
          renderItem={({ item }) => (
            <View style={[styles.row, 'view' in item && item.view.kind === 'payment' && styles.card]}>
              {item.day ? <Text style={[styles.day, { color: palette.muted }]}>{item.day}</Text> : null}
              {'said' in item ? <LoggingRow said={item.said} onOpen={logging.open} /> : <MessageRow row={item} chat={chat} locked={locked} onOpen={sheet.show} />}
            </View>
          )}
          viewabilityConfig={HALF_SEEN}
          onViewableItemsChanged={logging.onViewableItemsChanged}
          // Inverted, so this is the end of the thread.
          ListHeaderComponent={
            <View style={{ paddingTop: under }}>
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
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: space.row }}
          maintainVisibleContentPosition={atEnd ? undefined : HOLD_FIRST}
          renderScrollComponent={renderThreadHoldingEnd}
          onScroll={({ nativeEvent }) => {
            end.current = nativeEvent.contentOffset.y < NEAR_END;
            setAtEnd(end.current);
          }}
          scrollEventThrottle={100}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={pulled} onRefresh={refresh} progressViewOffset={under} tintColor={palette.accent} />}
          style={styles.fill}
        />
      ) : (
        <View style={styles.center}>{readError ? <Problem text={readError} onRetry={tryAgain} /> : <ActivityIndicator color={palette.accent} accessibilityLabel="Loading" />}</View>
      )}
      <View pointerEvents="none" style={[styles.top, { height: space.row + 16, backgroundImage: `linear-gradient(180deg, ${palette.bg} 0%, ${palette.bg} 60%, ${palette.pageClear} 100%)` }]} />
      <View pointerEvents="none" style={[styles.bottom, { height: under, backgroundImage: `linear-gradient(0deg, ${palette.bg} 0%, ${palette.bg} 45%, ${palette.pageClear} 100%)` }]} />
      <View pointerEvents="box-none" onLayout={({ nativeEvent }) => setDock(nativeEvent.layout.height)} style={[styles.bottom, { bottom: below }]}>
        {/* With the keyboard up there's no room for follow-ups. */}
        {prompt && !(keyboard && prompt.kind === 'followUps') ? <PromptRow key={prompt.kind} prompt={prompt} chat={chat} onPick={pick} /> : null}
        <Composer draft={draft} locked={locked} onSend={(text, sent) => void chat.say(text, sent)} onPhoto={(uri) => void chat.sendPhoto(uri)} />
      </View>
      <ReasonSheet sheet={sheet} chat={chat} state={state} />
      {logging.pages}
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
  row: { paddingTop: GAP, gap: GAP },
  card: { paddingTop: GAP + CARD_ROOM, paddingBottom: CARD_ROOM },
  day: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
  top: { position: 'absolute', top: 0, left: 0, right: 0 },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0 },
  error: { marginTop: GAP, padding: 12, borderWidth: 1, borderRadius: Corners.card, borderCurve: 'continuous', fontSize: 15, lineHeight: 22 },
  problem: { alignItems: 'center', gap: 4, paddingTop: 16 },
  problemText: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
