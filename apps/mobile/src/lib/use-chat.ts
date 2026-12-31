import { useIsFocused } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

import { motionReduced } from '@/lib/accessibility';
import { askForAi } from '@/lib/ai-permission';
import { useAuth } from '@/lib/auth';
import { loadHistory, send, sendTurn } from '@/lib/chat';
import { createChat, type Chat, type ChatState } from '@/lib/chat-store';
import { useLive } from '@/lib/live';
import { useMarkOverviewStale } from '@/lib/overview';
import { keepThreadCopy, openThreadCopy } from '@/lib/thread-cache';
import { failed, succeeded } from '@/lib/write';

/** Returning to the tab reads again only after this long; the live connection covers the rest. */
export const STALE_MS = 30_000;

const tap = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
/** The tap for a category goes with the card's own motion, so Reduce Motion turns off both. */
const MOMENTS = { sent: tap, picked: () => (motionReduced() ? undefined : tap()), saved: succeeded, failed };

export function useChat(atBottom: boolean): { chat: Chat; state: ChatState } {
  const ownerId = useAuth().session?.user.id ?? '';
  const ledgerChanged = useMarkOverviewStale();
  const { onScreen, unread, listen } = useLive();
  const focused = useIsFocused();
  const [chat] = useState(() =>
    createChat(
      {
        allowed: askForAi,
        history: loadHistory,
        turn: sendTurn,
        send,
        keep: (messages) => keepThreadCopy(ownerId, messages),
        ledgerChanged,
        feel: (moment) => MOMENTS[moment](),
        revealsWords: () => !motionReduced(),
        announce: (text) => AccessibilityInfo.announceForAccessibility(text),
      },
      openThreadCopy(ownerId),
    ),
  );
  const state = useSyncExternalStore(chat.subscribe, chat.getState);

  useEffect(() => chat.start(), [chat]);
  useEffect(() => {
    if (onScreen) void chat.refresh();
  }, [onScreen, chat]);
  useEffect(() => {
    if (focused) void chat.refreshIfOlderThan(STALE_MS);
  }, [focused, chat]);
  useEffect(() => listen((event) => (event.type === 'inserted' ? chat.inserted(event.id) : void chat.refresh())), [listen, chat]);

  const newest = state.messages.findLast((message) => message.role === 'assistant' && message.text.trim());
  const looking = focused && onScreen && state.fresh;
  useEffect(() => {
    if (looking) return () => unread.left();
  }, [looking, unread]);
  useEffect(() => {
    if (looking && atBottom && newest) void unread.seen(newest.id);
  }, [looking, atBottom, newest, unread]);

  return { chat, state };
}
